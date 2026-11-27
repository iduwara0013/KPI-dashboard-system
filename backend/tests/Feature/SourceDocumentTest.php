<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

class SourceDocumentTest extends TestCase
{
    use RefreshDatabase;

    private function createUser(string $name, string $epf, string $role = 'member'): User
    {
        return User::create([
            'name' => $name,
            'email' => strtolower($epf).'@cpstl.test',
            'password' => Hash::make('secret123'),
            'employee_number' => $epf,
            'designation' => 'Staff',
            'system_role' => $role,
            'is_active' => true,
        ]);
    }

    public function test_source_document_upload_hierarchy_access_and_structured_zip_export(): void
    {
        Storage::fake('local');

        $admin = $this->createUser('Admin User', 'ADM01', 'super_admin');
        $editor = $this->createUser('Plan Editor', 'ED01', 'plan_editor');
        $md = $this->createUser('Managing Director', 'MD01', 'md');
        $hof = $this->createUser('Chief Officer', '14673', 'member');
        $srMgr = $this->createUser('Deputy Manager', '16503', 'member');
        $mgr = $this->createUser('Data Center Head', '11473', 'member');
        $emp = $this->createUser('K R Prasanna', '16648', 'member');
        $peer = $this->createUser('Other Staff', '17013', 'member');

        $deptId = DB::table('departments')->insertGetId([
            'name' => 'Information Systems',
            'code' => 'FN-11',
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        foreach ([
            [$editor->id, 'employee'],
            [$hof->id, 'hof'],
            [$srMgr->id, 'manager'],
            [$mgr->id, 'manager'],
            [$emp->id, 'employee'],
            [$peer->id, 'employee'],
        ] as [$uid, $resp]) {
            DB::table('department_memberships')->insert([
                'user_id' => $uid,
                'department_id' => $deptId,
                'responsibility' => $resp,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        // Reporting chain: emp -> mgr -> srMgr -> hof, and peer -> mgr (unrelated sibling)
        foreach ([
            [$srMgr->id, $hof->id],
            [$mgr->id, $srMgr->id],
            [$emp->id, $mgr->id],
            [$peer->id, $mgr->id],
        ] as [$uid, $mid]) {
            DB::table('reporting_relationships')->insert([
                'user_id' => $uid,
                'manager_id' => $mid,
                'department_id' => $deptId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        // Create & publish plan with Finance (Delivery) + Internal Processes (Operational)
        $planRes = $this->actingAs($editor)->postJson('/api/planning/plans', [
            'code' => 'PLAN-2026-DOC',
            'title' => '2026 IS Plan',
            'owner_id' => $hof->id,
            'year' => 2026,
            'kpas' => [
                [
                    'code' => 'KPA-01',
                    'title' => 'Ensure utilization of Capital Budget',
                    'department_id' => $deptId,
                    'category' => 'Finance',
                    'weight' => 0.5,
                    'kpis' => [[
                        'code' => 'KPI-01',
                        'title' => 'Capital Budget Measures',
                        'weight' => 1.0,
                        'target_value' => 100,
                        'target_unit' => 'percent',
                        'frequency' => 'Monthly',
                        'direction' => 'higher',
                        'source_document' => "1. Financial Statements\n2. Master Procurement Plan (MPP)",
                        'activities' => [[
                            'code' => 'ACT-01-1',
                            'title' => 'Plan and implement approved projects',
                            'weight' => 1.0,
                            'execution_mode' => 'delivery',
                            'due_date' => '2026-12-31',
                            'sub_activities' => [],
                        ]],
                    ]],
                ],
                [
                    'code' => 'KPA-06',
                    'title' => 'Ensure to maintain unplanned Downtime',
                    'department_id' => $deptId,
                    'category' => 'Internal Processes',
                    'weight' => 0.5,
                    'kpis' => [[
                        'code' => 'KPI-06',
                        'title' => 'Unplanned Downtime Measures',
                        'weight' => 1.0,
                        'target_value' => 1,
                        'target_unit' => 'hours',
                        'frequency' => 'Monthly',
                        'direction' => 'lower',
                        'source_document' => "1. Status of unplanned Downtime\n2. SAP Mail notification",
                        'activities' => [[
                            'code' => 'ACT-06-1',
                            'title' => 'Monitor network systems continuously',
                            'weight' => 1.0,
                            'execution_mode' => 'operational',
                            'sla_hours' => 4,
                            'due_date' => '2026-12-31',
                            'sub_activities' => [],
                        ]],
                    ]],
                ],
            ],
        ])->assertCreated();

        $planId = $planRes->json('id');
        $planRow = DB::table('performance_plans')->find($planId);
        $this->actingAs($editor)->postJson("/api/planning/plans/{$planId}/publish", [
            'revision' => $planRow->revision,
        ])->assertOk();
        $planRow = DB::table('performance_plans')->find($planId);

        // HOF delegates both KPIs to srMgr -> handoff to mgr -> mgr assigns both activities to emp
        foreach (['KPI-01', 'KPI-06'] as $kpiCode) {
            $this->actingAs($hof)->postJson('/api/hof/kpi-assignments', [
                'plan_id' => $planId,
                'kpi_code' => $kpiCode,
                'source_revision' => $planRow->published_revision,
                'version' => 0,
                'assignee_ids' => [$srMgr->id],
                'due_date' => '2026-12-31',
            ])->assertOk();
        }

        $delegations = DB::table('kpi_delegations')->where('plan_id', $planId)->get();
        foreach ($delegations as $del) {
            $this->actingAs($srMgr)->postJson('/api/delivery/kpi-handoffs', [
                'source_kind' => 'root',
                'source_id' => $del->id,
                'version' => $del->version,
                'assignee_id' => $mgr->id,
                'due_date' => '2026-12-31',
            ])->assertOk();
        }

        $deliveryAsgn = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-01-1')->first();
        $opAsgn = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-06-1')->first();
        $mgrDeliveryTask = DB::table('delivery_tasks')->where('assignment_id', $deliveryAsgn->id)->where('assignee_id', $mgr->id)->where('is_active', true)->first();
        $mgrOpTask = DB::table('delivery_tasks')->where('assignment_id', $opAsgn->id)->where('assignee_id', $mgr->id)->where('is_active', true)->first();

        // mgr assigns both activities to emp via co-owners endpoint
        $this->actingAs($mgr)->postJson("/api/delivery/assignments/{$deliveryAsgn->id}/co-owners", [
            'parent_task_id' => $mgrDeliveryTask->id,
            'version' => $mgrDeliveryTask->version,
            'assignee_ids' => [$emp->id],
        ])->assertOk();

        $this->actingAs($mgr)->postJson("/api/delivery/assignments/{$opAsgn->id}/co-owners", [
            'parent_task_id' => $mgrOpTask->id,
            'version' => $mgrOpTask->version,
            'assignee_ids' => [$emp->id],
        ])->assertOk();

        $empDeliveryTask = DB::table('delivery_tasks')->where('assignment_id', $deliveryAsgn->id)->where('assignee_id', $emp->id)->where('is_active', true)->first();
        $empOpTask = DB::table('delivery_tasks')->where('assignment_id', $opAsgn->id)->where('assignee_id', $emp->id)->where('is_active', true)->first();

        // 1. Employee uploads Excel + Word Source Documents on the Operational activity (without task submission!)
        $xlsxFile = UploadedFile::fake()->createWithContent('Downtime_Log_Mar.xlsx', "PK\x03\x04dummy-xlsx-content");
        $docxFile = UploadedFile::fake()->createWithContent('SAP_Notification.docx', "PK\x03\x04dummy-docx-content");

        $uploadRes = $this->actingAs($emp)->post('/api/evaluation-documents/upload', [
            'work_assignment_id' => $opAsgn->id,
            'task_id' => $empOpTask->id,
            'document_label' => 'Status of unplanned Downtime',
            'note' => 'March 2026 uptime logs',
            'files' => [$xlsxFile, $docxFile],
        ], ['Accept' => 'application/json'])->assertCreated();

        $uploadedId = $uploadRes->json('documents.0.id');
        $this->assertNotNull($uploadedId);

        // Disallowed PHP file is rejected
        $badFile = UploadedFile::fake()->createWithContent('shell.php', '<?php echo 1;');
        $this->actingAs($emp)->post('/api/evaluation-documents/upload', [
            'work_assignment_id' => $opAsgn->id,
            'files' => [$badFile],
        ], ['Accept' => 'application/json'])->assertStatus(422);

        // 2. Employee ALSO submits Delivery task with a PDF proof file — must be unified into their folder & ZIP!
        $pdfProof = UploadedFile::fake()->createWithContent('Financial_Statement_Q1.pdf', '%PDF-1.4 dummy-pdf-proof');
        $this->actingAs($emp)->post("/api/delivery/tasks/{$empDeliveryTask->id}/submit", [
            'version' => $empDeliveryTask->version,
            'evidence' => 'Completed capital budget plan with Financial Statement PDF.',
            'attachments' => [$pdfProof],
        ], ['Accept' => 'application/json'])->assertOk();

        // 3. Manager (11473) uploads a PDF source document of their own on Finance activity
        $mgrPdf = UploadedFile::fake()->createWithContent('MPP_Summary_2026.pdf', '%PDF-1.4 manager-mpp');
        $this->actingAs($mgr)->post('/api/evaluation-documents/upload', [
            'work_assignment_id' => $deliveryAsgn->id,
            'document_label' => 'Master Procurement Plan (MPP)',
            'files' => [$mgrPdf],
        ], ['Accept' => 'application/json'])->assertCreated();

        // 4. Verify Hierarchy Access Control:
        // - Direct manager (mgr), Senior Manager (srMgr, 2 levels up!), HOF, MD, Admin can ALL see & download emp's doc
        foreach ([$emp, $mgr, $srMgr, $hof, $md, $admin] as $viewer) {
            $this->actingAs($viewer)->get("/api/evaluation-documents/{$uploadedId}/download")->assertOk();
        }

        // - Senior Manager (2 levels above emp) can ALSO download emp's task submission proof attachment!
        $proofAttId = DB::table('evidence_attachments')->where('attachable_type', 'task_submission')->value('id');
        $this->actingAs($srMgr)->get("/api/attachments/{$proofAttId}")->assertOk();

        // - Unrelated peer employee CANNOT view/download emp's document or export emp's ZIP!
        $this->actingAs($peer)->get("/api/evaluation-documents/{$uploadedId}/download")->assertForbidden();
        $this->actingAs($peer)->get("/api/evaluation-documents/export/person/{$emp->id}/2026")->assertForbidden();

        // - MD cannot upload (read-only)
        $this->actingAs($md)->post('/api/evaluation-documents/upload', [
            'work_assignment_id' => $opAsgn->id,
            'files' => [UploadedFile::fake()->createWithContent('md.pdf', '%PDF-1.4 md')],
        ], ['Accept' => 'application/json'])->assertForbidden();

        // 5. Verify Senior Manager workspace shows self + mgr + emp with exact unified document counts
        $wsRes = $this->actingAs($srMgr)->getJson('/api/evaluation-documents/workspace?year=2026')->assertOk();
        $peopleById = collect($wsRes->json('people'))->keyBy('id');
        $this->assertEquals(3, $peopleById->get($emp->id)['document_count']); // 2 source docs + 1 task proof!
        $this->assertEquals(1, $peopleById->get($mgr->id)['document_count']);

        // 6. Verify Single-Person Structured ZIP Export ({EPF}_{Name}/{Balance_Scorecard}/{KPA}/{file} + Document_Index.csv)
        $personZipRes = $this->actingAs($srMgr)->get("/api/evaluation-documents/export/person/{$emp->id}/2026")->assertOk();
        $zipFile = $personZipRes->getFile()->getPathname();
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($zipFile) === true);
        $entries = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $entries[] = $zip->getNameIndex($i);
        }
        $zip->close();

        $this->assertContains('Document_Index.csv', $entries);
        $this->assertTrue(collect($entries)->contains(fn ($p) => str_starts_with($p, '16648_K_R_Prasanna/Internal_Processes/KPA-06_') && str_ends_with($p, '/Downtime_Log_Mar.xlsx')));
        $this->assertTrue(collect($entries)->contains(fn ($p) => str_starts_with($p, '16648_K_R_Prasanna/Internal_Processes/KPA-06_') && str_ends_with($p, '/SAP_Notification.docx')));
        $this->assertTrue(collect($entries)->contains(fn ($p) => str_starts_with($p, '16648_K_R_Prasanna/Finance/KPA-01_') && str_ends_with($p, '/Financial_Statement_Q1.pdf')));

        // 7. Verify Team Structured ZIP Export contains BOTH 11473 and 16648 folders!
        $teamZipRes = $this->actingAs($hof)->get('/api/evaluation-documents/export/team/2026')->assertOk();
        $teamZip = new ZipArchive;
        $this->assertTrue($teamZip->open($teamZipRes->getFile()->getPathname()) === true);
        $teamEntries = [];
        for ($i = 0; $i < $teamZip->numFiles; $i++) {
            $teamEntries[] = $teamZip->getNameIndex($i);
        }
        $teamZip->close();

        $this->assertTrue(collect($teamEntries)->contains(fn ($p) => str_starts_with($p, '16648_K_R_Prasanna/')));
        $this->assertTrue(collect($teamEntries)->contains(fn ($p) => str_starts_with($p, '11473_Data_Center_Head/Finance/KPA-01_') && str_ends_with($p, '/MPP_Summary_2026.pdf')));

        // 8. Delete own uploaded document works for uploader and is blocked for non-uploader
        $this->actingAs($mgr)->deleteJson("/api/evaluation-documents/{$uploadedId}")->assertForbidden();
        $this->actingAs($emp)->deleteJson("/api/evaluation-documents/{$uploadedId}")->assertOk();
        $this->assertDatabaseMissing('source_documents', ['id' => $uploadedId]);
    }
}
