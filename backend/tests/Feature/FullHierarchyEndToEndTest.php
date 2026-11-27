<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class FullHierarchyEndToEndTest extends TestCase
{
    use RefreshDatabase;

    private function makeUser(string $name, string $epf, string $role = 'member'): User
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

    private function scorecardPct(User $viewer, int $ownerId, int $year = 2026): float
    {
        $res = $this->actingAs($viewer)->getJson("/api/scorecard/{$ownerId}/{$year}")->assertOk();

        return round((float) $res->json('summary.overall_confirmed_pct'), 2);
    }

    public function test_four_level_top_down_split_delegation_individual_submissions_and_individual_deductions(): void
    {
        Storage::fake('local');

        $editor = $this->makeUser('Plan Editor', '17568', 'plan_editor');
        $hof = $this->makeUser('G A S GAJADEERA', '14673');
        $srMgr = $this->makeUser('W N A C PRIYASHANTHA', '16503');
        $subMgr = $this->makeUser('A G L C WIJETHUNGA', '11473');
        $coMgrA = $this->makeUser('E M S SAKUNTHALA', '11434');
        $coMgrB = $this->makeUser('U G PATHIRATNE', '16502');
        $emp1 = $this->makeUser('K R PRASANNA', '16648');
        $emp2 = $this->makeUser('W S M R K SENEVIRATHNA', '17013');
        $emp3 = $this->makeUser('G PRATHEEP', '17514');
        $emp4 = $this->makeUser('L S NANAYAKKARA', '17516');
        $finStaff = $this->makeUser('Finance Reporter', '90001');

        $isDept = DB::table('departments')->insertGetId([
            'name' => 'Information Systems', 'code' => 'FN-11', 'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $finDept = DB::table('departments')->insertGetId([
            'name' => 'Finance', 'code' => 'FN-02', 'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        foreach ([
            [$editor->id, $isDept, 'employee'],
            [$hof->id, $isDept, 'hof'],
            [$srMgr->id, $isDept, 'manager'],
            [$subMgr->id, $isDept, 'manager'],
            [$coMgrA->id, $isDept, 'manager'],
            [$coMgrB->id, $isDept, 'manager'],
            [$emp1->id, $isDept, 'employee'],
            [$emp2->id, $isDept, 'employee'],
            [$emp3->id, $isDept, 'employee'],
            [$emp4->id, $isDept, 'employee'],
            [$finStaff->id, $finDept, 'employee'],
        ] as [$uid, $did, $resp]) {
            DB::table('department_memberships')->insert([
                'user_id' => $uid, 'department_id' => $did, 'responsibility' => $resp, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }

        foreach ([
            [$srMgr->id, $hof->id],
            [$coMgrA->id, $hof->id],
            [$coMgrB->id, $hof->id],
            [$subMgr->id, $srMgr->id],
            [$emp1->id, $subMgr->id],
            [$emp2->id, $subMgr->id],
            [$emp3->id, $subMgr->id],
            [$emp4->id, $subMgr->id],
        ] as [$uid, $mid]) {
            DB::table('reporting_relationships')->insert([
                'user_id' => $uid, 'manager_id' => $mid, 'department_id' => $isDept, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }

        // KPA-01 Finance (40%): ACT-01-1 (Delivery 20%), ACT-01-2 (Delivery 20%)
        // KPA-02 Internal Processes (40%): ACT-02-1 (Operational/SLA 4h, 40%)
        // KPA-03 Learning & Growth (20%): ACT-03-1 (Delivery 20%)
        $planRes = $this->actingAs($editor)->postJson('/api/planning/plans', [
            'code' => 'PLAN-E2E-2026',
            'title' => '2026 Full E2E Hierarchy Plan',
            'owner_id' => $hof->id,
            'year' => 2026,
            'kpas' => [
                [
                    'code' => 'KPA-01', 'title' => 'Capital Budget Utilization', 'department_id' => $isDept, 'category' => 'Finance', 'weight' => 0.4,
                    'kpis' => [[
                        'code' => 'KPI-01', 'title' => 'Capital Budget KPI', 'weight' => 1.0, 'target_value' => 100, 'target_unit' => 'percent', 'frequency' => 'Monthly', 'direction' => 'higher',
                        'activities' => [
                            ['code' => 'ACT-01-1', 'title' => 'Plan approved network projects', 'weight' => 0.5, 'execution_mode' => 'delivery', 'due_date' => '2026-12-31', 'sub_activities' => []],
                            ['code' => 'ACT-01-2', 'title' => 'Execute budget review', 'weight' => 0.5, 'execution_mode' => 'delivery', 'due_date' => '2026-12-31', 'sub_activities' => []],
                        ],
                    ]],
                ],
                [
                    'code' => 'KPA-02', 'title' => 'Unplanned Downtime Control', 'department_id' => $isDept, 'category' => 'Internal Processes', 'weight' => 0.4,
                    'kpis' => [[
                        'code' => 'KPI-02', 'title' => 'Zero Unplanned Downtime', 'weight' => 1.0, 'target_value' => 1, 'target_unit' => 'hours', 'frequency' => 'Monthly', 'direction' => 'lower',
                        'activities' => [
                            ['code' => 'ACT-02-1', 'title' => 'Maintain network uptime within 4h SLA', 'weight' => 1.0, 'execution_mode' => 'operational', 'sla_hours' => 4, 'due_date' => '2026-12-31', 'sub_activities' => []],
                        ],
                    ]],
                ],
                [
                    'code' => 'KPA-03', 'title' => 'Leadership & Training', 'department_id' => $isDept, 'category' => 'Learning and Growth', 'weight' => 0.2,
                    'kpis' => [[
                        'code' => 'KPI-03', 'title' => 'Complete Leadership Programs', 'weight' => 1.0, 'target_value' => 100, 'target_unit' => 'percent', 'frequency' => 'Monthly', 'direction' => 'higher',
                        'activities' => [
                            ['code' => 'ACT-03-1', 'title' => 'Complete annual training workshops', 'weight' => 1.0, 'execution_mode' => 'delivery', 'due_date' => '2026-12-31', 'sub_activities' => []],
                        ],
                    ]],
                ],
            ],
        ])->assertCreated();

        $planId = $planRes->json('id');
        $plan = DB::table('performance_plans')->find($planId);
        $this->actingAs($editor)->postJson("/api/planning/plans/{$planId}/publish", ['revision' => $plan->revision])->assertOk();
        $plan = DB::table('performance_plans')->find($planId);

        // TOP-DOWN STEP 1: HOF assigns Finance & KPI-02 to srMgr, shares KPA-03 with coMgrA & coMgrB
        $this->actingAs($hof)->postJson('/api/hof/kpa-assignments', [
            'plan_id' => $planId, 'category' => 'Finance', 'source_revision' => $plan->published_revision, 'assignee_ids' => [$srMgr->id],
        ])->assertOk();
        $this->actingAs($hof)->postJson('/api/hof/kpi-assignments', [
            'plan_id' => $planId, 'kpi_code' => 'KPI-02', 'source_revision' => $plan->published_revision, 'version' => 0, 'assignee_ids' => [$srMgr->id],
        ])->assertOk();
        $this->actingAs($hof)->postJson('/api/hof/kpa-assignments', [
            'plan_id' => $planId, 'kpa_code' => 'KPA-03', 'source_revision' => $plan->published_revision, 'assignee_ids' => [$coMgrA->id, $coMgrB->id],
        ])->assertOk();

        // TOP-DOWN STEP 2: srMgr hands off KPI-01 & KPI-02 to subMgr (11473)
        foreach (DB::table('kpi_delegations')->where('plan_id', $planId)->where('assignee_id', $srMgr->id)->get() as $del) {
            $this->actingAs($srMgr)->postJson('/api/delivery/kpi-handoffs', [
                'source_kind' => 'root', 'source_id' => $del->id, 'version' => $del->version, 'assignee_id' => $subMgr->id,
            ])->assertOk();
        }

        // Baseline: 40% Operational of HOF (50% of 11473 & 16503)
        $this->assertEquals(50.0, $this->scorecardPct($subMgr, $subMgr->id));
        $this->assertEquals(50.0, $this->scorecardPct($srMgr, $srMgr->id));
        $this->assertEquals(40.0, $this->scorecardPct($hof, $hof->id));

        // TOP-DOWN STEP 3: subMgr (11473) splits activities into individual % tasks!
        $a11 = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-01-1')->first();
        $a12 = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-01-2')->first();
        $a21 = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-02-1')->first();
        $t11 = DB::table('delivery_tasks')->where('assignment_id', $a11->id)->where('assignee_id', $subMgr->id)->where('is_active', true)->first();
        $t12 = DB::table('delivery_tasks')->where('assignment_id', $a12->id)->where('assignee_id', $subMgr->id)->where('is_active', true)->first();
        $t21 = DB::table('delivery_tasks')->where('assignment_id', $a21->id)->where('assignee_id', $subMgr->id)->where('is_active', true)->first();

        // Split ACT-01-1 with custom %: emp1 = 60%, emp2 = 40%
        $this->actingAs($subMgr)->postJson("/api/delivery/assignments/{$a11->id}/co-owners", [
            'parent_task_id' => $t11->id,
            'version' => $t11->version,
            'assignee_ids' => [$emp1->id, $emp2->id],
            'weights' => [(string) $emp1->id => 0.6, (string) $emp2->id => 0.4],
        ])->assertOk();

        // Keep ACT-01-2 with self (subMgr) — reviewer must be srMgr!
        $this->actingAs($subMgr)->postJson("/api/delivery/assignments/{$a12->id}/co-owners", [
            'parent_task_id' => $t12->id, 'version' => $t12->version, 'assignee_ids' => [$subMgr->id],
        ])->assertOk();

        // Assign Operational ACT-02-1 first to emp3 (100%), verify NOT locked, then split equally 50/50 between emp3 + emp4!
        $this->actingAs($subMgr)->postJson("/api/delivery/assignments/{$a21->id}/co-owners", [
            'parent_task_id' => $t21->id, 'version' => $t21->version, 'assignee_ids' => [$emp3->id],
        ])->assertOk();

        $subWs = $this->actingAs($subMgr)->getJson('/api/delivery/workspace')->assertOk();
        $opCard = collect($subWs->json('managed'))->firstWhere('activity_code', 'ACT-02-1');
        $this->assertFalse($opCard['breakdown_locked']);

        $t21Fresh = DB::table('delivery_tasks')->find($t21->id);
        $this->actingAs($subMgr)->postJson("/api/delivery/assignments/{$a21->id}/co-owners", [
            'parent_task_id' => $t21Fresh->id, 'version' => $t21Fresh->version, 'assignee_ids' => [$emp3->id, $emp4->id],
        ])->assertOk();

        $emp1Task = DB::table('delivery_tasks')->where('assignment_id', $a11->id)->where('parent_task_id', $t11->id)->where('assignee_id', $emp1->id)->where('is_active', true)->first();
        $emp2Task = DB::table('delivery_tasks')->where('assignment_id', $a11->id)->where('parent_task_id', $t11->id)->where('assignee_id', $emp2->id)->where('is_active', true)->first();
        $emp3Task = DB::table('delivery_tasks')->where('assignment_id', $a21->id)->where('parent_task_id', $t21->id)->where('assignee_id', $emp3->id)->where('is_active', true)->first();
        $emp4Task = DB::table('delivery_tasks')->where('assignment_id', $a21->id)->where('parent_task_id', $t21->id)->where('assignee_id', $emp4->id)->where('is_active', true)->first();

        $this->assertEquals(0.6, (float) $emp1Task->weight);
        $this->assertEquals(0.4, (float) $emp2Task->weight);
        $this->assertEquals(0.5, (float) $emp3Task->weight);
        $this->assertEquals(0.5, (float) $emp4Task->weight);

        // emp3 & emp4 both start at 100% operational baseline
        $this->assertEquals(100.0, $this->scorecardPct($emp3, $emp3->id));
        $this->assertEquals(100.0, $this->scorecardPct($emp4, $emp4->id));

        // INDIVIDUAL SUBMISSION #1: emp1 submits their 60% task -> subMgr approves at 80%
        // emp2 has NOT submitted yet -> emp2 MUST remain 0%!
        $this->actingAs($emp1)->post("/api/delivery/tasks/{$emp1Task->id}/submit", [
            'version' => $emp1Task->version,
            'evidence' => 'Submitted emp1 network project work.',
            'attachments' => [UploadedFile::fake()->createWithContent('emp1-plan.pdf', '%PDF-1.4 proof')],
        ], ['Accept' => 'application/json'])->assertOk();

        $sub1 = DB::table('task_submissions')->where('task_id', $emp1Task->id)->orderByDesc('id')->first();
        $emp1TaskFresh = DB::table('delivery_tasks')->find($emp1Task->id);
        $this->actingAs($subMgr)->postJson("/api/delivery/submissions/{$sub1->id}/review", [
            'version' => $emp1TaskFresh->version,
            'decision' => 'approved',
            'approved_score' => 80,
            'review_note' => 'Minor documentation gaps; approved at 80%.',
        ])->assertOk();

        // ACT-01-1 = 0.60 * 80% + 0.40 * 0% = 48.0%
        // 11473 & 16503 = 25%*48% + 25%*0% + 50%*100% = 12 + 0 + 50 = 62.0%
        // HOF = 20%*48% + 20%*0% + 40%*100% + 20%*0% = 9.6 + 40 = 49.6%
        $this->assertEquals(80.0, $this->scorecardPct($emp1, $emp1->id));
        $this->assertEquals(0.0, $this->scorecardPct($emp2, $emp2->id));
        $this->assertEquals(62.0, $this->scorecardPct($subMgr, $subMgr->id));
        $this->assertEquals(62.0, $this->scorecardPct($srMgr, $srMgr->id));
        $this->assertEquals(49.6, $this->scorecardPct($hof, $hof->id));

        // INDIVIDUAL SUBMISSION #2: emp2 submits their 40% task -> subMgr approves at 100%
        $this->actingAs($emp2)->postJson("/api/delivery/tasks/{$emp2Task->id}/submit", [
            'version' => $emp2Task->version,
            'evidence' => 'Submitted emp2 network configuration work.',
        ])->assertOk();
        $sub2 = DB::table('task_submissions')->where('task_id', $emp2Task->id)->orderByDesc('id')->first();
        $emp2TaskFresh = DB::table('delivery_tasks')->find($emp2Task->id);
        $this->actingAs($subMgr)->postJson("/api/delivery/submissions/{$sub2->id}/review", [
            'version' => $emp2TaskFresh->version,
            'decision' => 'approved',
            'approved_score' => 100,
        ])->assertOk();

        // ACT-01-1 = 0.60 * 80% + 0.40 * 100% = 88.0%
        // 11473 & 16503 = 25%*88% + 25%*0% + 50%*100% = 22 + 50 = 72.0%
        // HOF = 20%*88% + 40%*100% = 17.6 + 40 = 57.6%
        $this->assertEquals(80.0, $this->scorecardPct($emp1, $emp1->id));
        $this->assertEquals(100.0, $this->scorecardPct($emp2, $emp2->id));
        $this->assertEquals(72.0, $this->scorecardPct($subMgr, $subMgr->id));
        $this->assertEquals(72.0, $this->scorecardPct($srMgr, $srMgr->id));
        $this->assertEquals(57.6, $this->scorecardPct($hof, $hof->id));

        // KEEP WITH ME SUBMISSION: subMgr submits ACT-01-2 -> srMgr approves at 100%
        $selfTask = DB::table('delivery_tasks')->where('assignment_id', $a12->id)->where('parent_task_id', $t12->id)->where('is_active', true)->first();
        $this->assertEquals($srMgr->id, (int) $selfTask->reviewer_id);
        $this->actingAs($subMgr)->postJson("/api/delivery/tasks/{$selfTask->id}/submit", [
            'version' => $selfTask->version,
            'evidence' => 'Completed budget review.',
        ])->assertOk();
        $subSelf = DB::table('task_submissions')->where('task_id', $selfTask->id)->orderByDesc('id')->first();
        $selfTaskFresh = DB::table('delivery_tasks')->find($selfTask->id);
        $this->actingAs($srMgr)->postJson("/api/delivery/submissions/{$subSelf->id}/review", [
            'version' => $selfTaskFresh->version,
            'decision' => 'approved',
            'approved_score' => 100,
        ])->assertOk();

        // 11473 & 16503 = 25%*88% + 25%*100% + 50%*100% = 97.0%; HOF = 20%*88% + 20%*100% + 40%*100% = 77.6%
        $this->assertEquals(97.0, $this->scorecardPct($subMgr, $subMgr->id));
        $this->assertEquals(97.0, $this->scorecardPct($srMgr, $srMgr->id));
        $this->assertEquals(77.6, $this->scorecardPct($hof, $hof->id));

        // INDIVIDUAL OPERATIONAL DEDUCTION #1: subMgr deducts -20% ONLY from emp3 (emp4 stays 100%!)
        $incWs = $this->actingAs($subMgr)->getJson('/api/incidents/workspace')->assertOk();
        $this->assertTrue($incWs->json('can_direct_deduct'));
        $a21Meta = collect($incWs->json('assignments'))->firstWhere('id', $a21->id);
        $this->assertCount(2, $a21Meta['target_tasks']);

        $this->actingAs($subMgr)->postJson('/api/incidents/direct-deduction', [
            'work_assignment_id' => $a21->id,
            'target_task_id' => $emp3Task->id,
            'title' => 'Core switch outage exceeded 4h SLA (emp3 shift)',
            'deduction_pct' => 20,
            'deduction_reason' => 'emp3 did not execute failover on time.',
            'severity' => 'high',
        ])->assertCreated();

        // emp3 drops 100% -> 80%, emp4 STAYS 100%!
        // ACT-02-1 = 50%*80% + 50%*100% = 90.0%
        // 11473 & 16503 = 25%*88% + 25%*100% + 50%*90% = 22 + 25 + 45 = 92.0%
        // HOF = 20%*88% + 20%*100% + 40%*90% = 17.6 + 20 + 36 = 73.6%
        $this->assertEquals(80.0, $this->scorecardPct($emp3, $emp3->id));
        $this->assertEquals(100.0, $this->scorecardPct($emp4, $emp4->id));
        $this->assertEquals(92.0, $this->scorecardPct($subMgr, $subMgr->id));
        $this->assertEquals(92.0, $this->scorecardPct($srMgr, $srMgr->id));
        $this->assertEquals(73.6, $this->scorecardPct($hof, $hof->id));

        // INDIVIDUAL INCIDENT DEDUCTION #2: Finance reports outage -> subMgr deducts -10% ONLY from emp3!
        $repRes = $this->actingAs($finStaff)->postJson('/api/incidents/report', [
            'affected_department_id' => $finDept,
            'responsible_department_id' => $isDept,
            'work_assignment_id' => $a21->id,
            'severity' => 'critical',
            'title' => 'ERP connectivity outage in Finance',
            'description' => 'Network link down for Finance team.',
        ])->assertCreated();
        $incId = $repRes->json('id');

        $incWsAfter = $this->actingAs($subMgr)->getJson('/api/incidents/workspace')->assertOk();
        $reportedCard = collect($incWsAfter->json('incidents'))->firstWhere('id', $incId);
        $this->assertTrue($reportedCard['can_deduct']);

        $this->actingAs($subMgr)->postJson("/api/incidents/{$incId}/deduction", [
            'work_assignment_id' => $a21->id,
            'target_task_id' => $emp3Task->id,
            'deduction_pct' => 10,
            'deduction_reason' => 'Repeated link failure during emp3 duty.',
        ])->assertOk();

        // emp3 drops 80% -> 70%, emp4 STILL STAYS 100%!
        // ACT-02-1 = 50%*70% + 50%*100% = 85.0%
        // 11473 & 16503 = 22 + 25 + 42.5 = 89.5%; HOF = 17.6 + 20 + 34 = 71.6%
        $this->assertEquals(70.0, $this->scorecardPct($emp3, $emp3->id));
        $this->assertEquals(100.0, $this->scorecardPct($emp4, $emp4->id));
        $this->assertEquals(89.5, $this->scorecardPct($subMgr, $subMgr->id));
        $this->assertEquals(89.5, $this->scorecardPct($srMgr, $srMgr->id));
        $this->assertEquals(71.6, $this->scorecardPct($hof, $hof->id));

        // INDIVIDUAL DELIVERY DEDUCTIONS #3: deduct -10% + -5% ONLY from emp1 (emp2 stays 100%, NO double-subtraction!)
        $this->actingAs($subMgr)->postJson('/api/incidents/direct-deduction', [
            'work_assignment_id' => $a11->id,
            'target_task_id' => $emp1Task->id,
            'title' => 'Post-audit compliance finding #1 (emp1)',
            'deduction_pct' => 10,
            'deduction_reason' => 'Missing vendor quote in emp1 section.',
        ])->assertCreated();

        $this->assertEquals(70.0, $this->scorecardPct($emp1, $emp1->id));
        $this->assertEquals(100.0, $this->scorecardPct($emp2, $emp2->id));

        $this->actingAs($subMgr)->postJson('/api/incidents/direct-deduction', [
            'work_assignment_id' => $a11->id,
            'target_task_id' => $emp1Task->id,
            'title' => 'Post-audit compliance finding #2 (emp1)',
            'deduction_pct' => 5,
            'deduction_reason' => 'Late sign-off by emp1.',
        ])->assertCreated();

        // emp1: 80 - 15 = 65.0%, emp2: STILL 100.0%!
        // ACT-01-1 = 0.60 * 65% + 0.40 * 100% = 39 + 40 = 79.0%
        // 11473 & 16503 = 25%*79% + 25%*100% + 50%*85% = 19.75 + 25 + 42.5 = 87.25%
        // HOF = 20%*79% + 20%*100% + 40%*85% + 20%*0% = 15.8 + 20 + 34 = 69.8%
        $this->assertEquals(65.0, $this->scorecardPct($emp1, $emp1->id));
        $this->assertEquals(100.0, $this->scorecardPct($emp2, $emp2->id));
        $this->assertEquals(87.25, $this->scorecardPct($subMgr, $subMgr->id));
        $this->assertEquals(87.25, $this->scorecardPct($srMgr, $srMgr->id));
        $this->assertEquals(69.8, $this->scorecardPct($hof, $hof->id));

        // Verify Department Bulk Summary matches exact scores AND individual deduction counts!
        $deptRep = $this->actingAs($hof)->getJson("/api/reports/department/{$isDept}/2026")->assertOk();
        $rowsById = collect($deptRep->json('people'))->keyBy('user_id');
        $this->assertEquals(65.0, round((float) $rowsById->get($emp1->id)['confirmed_completion'], 2));
        $this->assertEquals(2, (int) $rowsById->get($emp1->id)['deduction_count']);
        $this->assertEquals(15.0, (float) $rowsById->get($emp1->id)['deduction_total_pct']);

        $this->assertEquals(100.0, round((float) $rowsById->get($emp2->id)['confirmed_completion'], 2));
        $this->assertEquals(0, (int) $rowsById->get($emp2->id)['deduction_count']);

        $this->assertEquals(70.0, round((float) $rowsById->get($emp3->id)['confirmed_completion'], 2));
        $this->assertEquals(2, (int) $rowsById->get($emp3->id)['deduction_count']);
        $this->assertEquals(30.0, (float) $rowsById->get($emp3->id)['deduction_total_pct']);

        $this->assertEquals(100.0, round((float) $rowsById->get($emp4->id)['confirmed_completion'], 2));
        $this->assertEquals(0, (int) $rowsById->get($emp4->id)['deduction_count']);

        $this->assertEquals(87.25, round((float) $rowsById->get($subMgr->id)['confirmed_completion'], 2));
        $this->assertEquals(87.25, round((float) $rowsById->get($srMgr->id)['confirmed_completion'], 2));
        $this->assertEquals(69.8, round((float) $rowsById->get($hof->id)['confirmed_completion'], 2));

        // Verify Self-Approval Prevention when manager keeps a split share with self!
        $a31 = DB::table('work_assignments')->where('plan_id', $planId)->where('activity_code', 'ACT-03-1')->first();
        $this->actingAs($coMgrA)->postJson("/api/delivery/assignments/{$a31->id}/co-owners", [
            'version' => $a31->version,
            'assignee_ids' => [$coMgrA->id],
        ])->assertOk();
        $sharedSelfTask = DB::table('delivery_tasks')->where('assignment_id', $a31->id)->where('is_active', true)->first();
        $this->assertEquals($hof->id, (int) $sharedSelfTask->reviewer_id);
    }
}
