<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class OperationalAndReportsTest extends TestCase
{
    use RefreshDatabase;

    public function test_operational_sla_cross_department_incidents_and_supervisor_deductions(): void
    {
        Storage::fake('local');
        $this->seed();

        $itDept = (int) DB::table('departments')->where('code', 'IT')->value('id');
        $otherDept = (int) DB::table('departments')->where('code', 'DIG')->value('id');

        $hof = User::where('employee_number', 'EMP001')->firstOrFail();
        $manager = User::where('employee_number', 'EMP004')->firstOrFail();
        $editor = User::where('employee_number', 'EMP011')->firstOrFail();
        $this->grantPlanningDepartments($editor, [$itDept]);

        $networkEngineer = User::factory()->create(['name' => 'Network Engineer', 'employee_number' => 'NET001', 'designation' => 'Network Engineer', 'system_role' => 'member', 'is_active' => true]);
        $financeUser = User::factory()->create(['name' => 'Finance Officer', 'employee_number' => 'FIN001', 'designation' => 'Accountant', 'system_role' => 'member', 'is_active' => true]);

        DB::table('department_memberships')->insert([
            ['user_id' => $networkEngineer->id, 'department_id' => $itDept, 'responsibility' => 'employee', 'responsibility_title' => 'Network Engineer', 'created_at' => now(), 'updated_at' => now()],
            ['user_id' => $financeUser->id, 'department_id' => $otherDept, 'responsibility' => 'employee', 'responsibility_title' => 'Accountant', 'created_at' => now(), 'updated_at' => now()],
        ]);
        DB::table('reporting_relationships')->insert([
            ['department_id' => $itDept, 'user_id' => $networkEngineer->id, 'manager_id' => $manager->id, 'created_at' => now(), 'updated_at' => now()],
        ]);

        // 1. Create and publish plan with Operational/SLA activity + Delivery activity
        $planId = $this->actingAs($editor)->postJson('/api/planning/plans', [
            'code' => 'OPS-IT-2026',
            'title' => 'IT Operational & Delivery Plan 2026',
            'owner_id' => $hof->id,
            'year' => 2026,
            'kpas' => [
                [
                    'code' => 'KPA-NET',
                    'title' => 'Network Infrastructure Availability',
                    'category' => 'Internal Processes',
                    'department_id' => $itDept,
                    'weight' => 1.0,
                    'kpis' => [
                        [
                            'code' => 'KPI-UPTIME',
                            'title' => 'Core LAN & Router Uptime',
                            'weight' => 1.0,
                            'target_value' => 99.5,
                            'target_unit' => 'percent',
                            'frequency' => 'Monthly',
                            'direction' => 'higher',
                            'source_document' => 'NMS Availability Report',
                            'activities' => [
                                [
                                    'code' => 'ACT-LAN',
                                    'title' => 'Monitor LAN switches, access points and critical network links',
                                    'weight' => 0.6,
                                    'execution_mode' => 'operational',
                                    'sla_hours' => 4,
                                    'due_date' => '2026-12-31',
                                ],
                                [
                                    'code' => 'ACT-DOC',
                                    'title' => 'Update network topology documentation',
                                    'weight' => 0.4,
                                    'execution_mode' => 'delivery',
                                    'due_date' => '2026-06-30',
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ])->assertCreated()->json('id');

        $this->actingAs($editor)->postJson("/api/planning/plans/{$planId}/publish", ['revision' => 1])->assertOk();

        // 2. Assign operational activity directly to Network Engineer -> starts at 100% automatically!
        $this->actingAs($hof)->postJson('/api/hof/assignments', [
            'plan_id' => $planId,
            'activity_code' => 'ACT-LAN',
            'source_revision' => 2,
            'version' => 0,
            'assignee_id' => $networkEngineer->id,
        ])->assertOk();

        $opsAssignment = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-LAN')->first();
        $this->assertEquals(100.0, (float) $opsAssignment->confirmed_progress);
        $opsTask = DB::table('delivery_tasks')->where('assignment_id', $opsAssignment->id)->first();
        $this->assertEquals(100.0, (float) $opsTask->confirmed_progress);
        $this->assertEquals('approved', $opsTask->status);

        // 3. Finance officer reports cross-department router failure with PDF proof
        $pdf = UploadedFile::fake()->create('router-outage-ticket.pdf', 120, 'application/pdf');
        $incidentId = $this->actingAs($financeUser)->post('/api/incidents/report', [
            'affected_department_id' => $otherDept,
            'responsible_department_id' => $itDept,
            'work_assignment_id' => $opsAssignment->id,
            'severity' => 'critical',
            'title' => 'Finance floor router down — payment processing halted',
            'description' => 'Core router offline for 8 hours, blocking payment approvals.',
            'started_at' => now()->subHours(8)->toDateTimeString(),
            'attachments' => [$pdf],
        ], ['Accept' => 'application/json'])->assertCreated()->json('id');

        $attachmentId = DB::table('evidence_attachments')->where('attachable_type', 'service_incident')->where('attachable_id', $incidentId)->value('id');
        $this->assertNotNull($attachmentId);

        // Authorized download by IT supervisor works; unrelated outside user would fail
        $this->actingAs($manager)->get("/api/attachments/{$attachmentId}")->assertOk();

        // Network engineer acknowledges & resolves
        $this->actingAs($networkEngineer)->postJson("/api/incidents/{$incidentId}/acknowledge")->assertOk();
        $this->actingAs($networkEngineer)->postJson("/api/incidents/{$incidentId}/resolve", [
            'resolution_note' => 'Replaced faulty SFP transceiver and restored routing.',
        ])->assertOk();

        // Finance user cannot apply deduction on IT staff (403)
        $this->actingAs($financeUser)->postJson("/api/incidents/{$incidentId}/deduction", [
            'deduction_pct' => 20,
            'deduction_reason' => 'Not authorized',
        ])->assertForbidden();

        // IT direct supervisor applies -15% deduction -> operational score drops from 100% to 85%
        $this->actingAs($manager)->postJson("/api/incidents/{$incidentId}/deduction", [
            'deduction_pct' => 15,
            'deduction_reason' => 'Exceeded 4-hour SLA by 4 hours impacting Finance payments.',
        ])->assertOk();

        $this->assertEquals(85.0, (float) DB::table('work_assignments')->where('id', $opsAssignment->id)->value('confirmed_progress'));
        $this->assertEquals(85.0, (float) DB::table('delivery_tasks')->where('id', $opsTask->id)->value('confirmed_progress'));

        // Direct supervisor deduction (-10% more -> 75%)
        $this->actingAs($manager)->postJson('/api/incidents/direct-deduction', [
            'work_assignment_id' => $opsAssignment->id,
            'title' => 'Unlogged switch firmware rollback',
            'deduction_pct' => 10,
            'deduction_reason' => 'Missed maintenance window procedure.',
            'severity' => 'medium',
        ])->assertCreated();

        $this->assertEquals(75.0, (float) DB::table('work_assignments')->where('id', $opsAssignment->id)->value('confirmed_progress'));

        // 4. Delivery task direct file upload + partial quality approval (75% requires reason)
        $this->actingAs($hof)->postJson('/api/hof/assignments', [
            'plan_id' => $planId,
            'activity_code' => 'ACT-DOC',
            'source_revision' => 2,
            'version' => 0,
            'assignee_id' => $networkEngineer->id,
        ])->assertOk();

        $docAssignment = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-DOC')->first();
        $docTask = DB::table('delivery_tasks')->where('assignment_id', $docAssignment->id)->first();
        $png = UploadedFile::fake()->createWithContent('topology.png', base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='));

        $this->actingAs($networkEngineer)->post("/api/delivery/tasks/{$docTask->id}/submit", [
            'version' => $docTask->version,
            'evidence' => 'Uploaded updated rack & core switch diagrams.',
            'attachments' => [$png],
        ], ['Accept' => 'application/json'])->assertOk();

        $sub = DB::table('task_submissions')->where('task_id', $docTask->id)->orderByDesc('id')->first();
        $taskAttachmentId = DB::table('evidence_attachments')->where('attachable_type', 'task_submission')->where('attachable_id', $sub->id)->value('id');
        $this->assertNotNull($taskAttachmentId);
        // Finance user (outside IT dept) cannot download IT task attachment
        $this->actingAs($financeUser)->get("/api/attachments/{$taskAttachmentId}")->assertForbidden();
        // HOF (reviewer) can download
        $this->actingAs($hof)->get("/api/attachments/{$taskAttachmentId}")->assertOk();

        $docTask = DB::table('delivery_tasks')->find($docTask->id);
        // Partial score without review_note is rejected (422)
        $this->actingAs($hof)->postJson("/api/delivery/submissions/{$sub->id}/review", [
            'version' => $docTask->version,
            'decision' => 'approved',
            'approved_score' => 75,
        ])->assertUnprocessable();

        // Partial score WITH supervisor reason succeeds and updates confirmed progress to 75%
        $this->actingAs($hof)->postJson("/api/delivery/submissions/{$sub->id}/review", [
            'version' => $docTask->version,
            'decision' => 'approved',
            'approved_score' => 75,
            'review_note' => 'Diagrams complete but IP allocation appendix missed branch switches.',
        ])->assertOk();

        $this->assertEquals(75.0, (float) DB::table('delivery_tasks')->where('id', $docTask->id)->value('confirmed_progress'));
        $this->assertEquals(75.0, (float) DB::table('work_assignments')->where('id', $docAssignment->id)->value('confirmed_progress'));

        // 5. Monthly KPI direct file upload
        $ws = $this->actingAs($hof)->getJson('/api/kpi-results/workspace?period=2026-03')->assertOk()->json();
        $kpiRow = collect($ws['rows'])->firstWhere('kpi_code', 'KPI-UPTIME');
        $this->assertNotNull($kpiRow);
        $reportPdf = UploadedFile::fake()->create('nms-march-2026.pdf', 80, 'application/pdf');
        $this->actingAs($hof)->post('/api/kpi-results/submit', [
            'plan_id' => $planId,
            'kpi_code' => 'KPI-UPTIME',
            'context' => $kpiRow['context'],
            'month' => 3,
            'attempt' => 0,
            'actual_value' => 99.8,
            'evidence' => 'NMS monthly uptime summary attached.',
            'attachments' => [$reportPdf],
        ], ['Accept' => 'application/json'])->assertCreated();

        $monthlySubId = DB::table('monthly_kpi_submissions')->where('plan_id', $planId)->value('id');
        $monthlyAttId = DB::table('evidence_attachments')->where('attachable_type', 'monthly_kpi_submission')->where('attachable_id', $monthlySubId)->value('id');
        $this->assertNotNull($monthlyAttId);
        $this->actingAs($hof)->get("/api/attachments/{$monthlyAttId}")->assertOk();

        // 6. Clone Plan (2026 -> 2027) preserves source_document, execution_mode, sla_hours, and shifts due dates
        $clonedId = $this->actingAs($editor)->postJson("/api/planning/plans/{$planId}/clone", [
            'year' => 2027,
            'code' => 'OPS-IT-2027',
            'title' => 'IT Operational & Delivery Plan 2027',
        ])->assertCreated()->json('id');

        $clonedDoc = $this->actingAs($editor)->getJson("/api/planning/plans/{$clonedId}")->assertOk()->json('plan');
        $this->assertEquals(2027, $clonedDoc['year']);
        $this->assertEquals('draft', $clonedDoc['status']);
        $this->assertEquals('NMS Availability Report', $clonedDoc['kpas'][0]['kpis'][0]['source_document']);
        $this->assertEquals('operational', $clonedDoc['kpas'][0]['kpis'][0]['activities'][0]['execution_mode']);
        $this->assertEquals(4, $clonedDoc['kpas'][0]['kpis'][0]['activities'][0]['sla_hours']);
        $this->assertEquals('2027-06-30', $clonedDoc['kpas'][0]['kpis'][0]['activities'][1]['due_date']);

        // 7. Department Bulk Summary & Quarterly Appraisal Freeze
        $md = User::factory()->create(['name' => 'Managing Director', 'employee_number' => 'MD999', 'designation' => 'Managing Director', 'system_role' => 'md', 'is_active' => true]);

        $summary = $this->actingAs($hof)->getJson("/api/reports/department/{$itDept}/2026")->assertOk()->json();
        $this->assertTrue($summary['can_freeze']);
        $engSummary = collect($summary['people'])->firstWhere('user_id', $networkEngineer->id);
        $this->assertNotNull($engSummary);
        $this->assertEquals(2, $engSummary['deduction_count']);
        $this->assertEquals(25.0, (float) $engSummary['deduction_total_pct']);

        // Freeze Q1 snapshot
        $snapshotId = $this->actingAs($hof)->postJson('/api/reports/appraisals/freeze', [
            'department_id' => $itDept,
            'year' => 2026,
            'period_code' => 'Q1',
            'note' => 'Q1 2026 HR Appraisal Sign-off',
        ])->assertCreated()->json('id');

        // Duplicate freeze rejected with 409
        $this->actingAs($hof)->postJson('/api/reports/appraisals/freeze', [
            'department_id' => $itDept,
            'year' => 2026,
            'period_code' => 'Q1',
        ])->assertStatus(409);

        // MD can read summary & frozen snapshot, but cannot freeze (403)
        $mdSummary = $this->actingAs($md)->getJson("/api/reports/department/{$itDept}/2026")->assertOk()->json();
        $this->assertFalse($mdSummary['can_freeze']);
        $this->assertCount(1, $mdSummary['snapshots']);
        $this->actingAs($md)->getJson("/api/reports/appraisals/{$snapshotId}")->assertOk()->assertJsonPath('period_code', 'Q1');
        $this->actingAs($md)->postJson('/api/reports/appraisals/freeze', [
            'department_id' => $itDept,
            'year' => 2026,
            'period_code' => 'Q2',
        ])->assertForbidden();
    }
}
