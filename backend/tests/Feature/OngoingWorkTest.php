<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class OngoingWorkTest extends TestCase
{
    use RefreshDatabase;

    private User $manager;

    private User $worker;

    private User $other;

    private User $editor;

    private int $assignment;

    private int $department;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(now()->setDate(2026, 11, 19)->setTime(10, 0));
        $this->seed();
        $hof = User::where('employee_number', 'EMP001')->firstOrFail();
        $this->manager = User::where('employee_number', 'EMP004')->firstOrFail();
        $this->worker = User::where('employee_number', 'EMP007')->firstOrFail();
        $this->other = User::where('employee_number', 'EMP008')->firstOrFail();
        $this->editor = User::where('employee_number', 'EMP011')->firstOrFail();
        $this->grantPlanningDepartments($this->editor);
        $this->department = (int) DB::table('departments')->where('code', 'IT')->value('id');
        $this->actingAs($this->editor);
        $plan = $this->postJson('/api/planning/plans', ['code' => 'ONGOING', 'title' => 'Annual network operations', 'year' => 2026, 'owner_id' => $hof->id,
            'kpas' => [['code' => 'AREA', 'title' => 'Network operations', 'department_id' => $this->department, 'weight' => 1, 'kpis' => [
                ['code' => 'KPI', 'title' => 'Network availability', 'weight' => 1, 'target_value' => 99.5, 'target_unit' => 'percent', 'frequency' => 'Monthly', 'direction' => 'higher',
                    'activities' => [['code' => 'ACT', 'title' => 'Resolve network issues', 'weight' => 1, 'due_date' => '2026-12-31']]],
            ]]]])->assertCreated()->json('id');
        $this->postJson('/api/planning/plans/'.$plan.'/publish', ['revision' => 1])->assertOk();
        $this->actingAs($hof)->postJson('/api/hof/assignments', ['plan_id' => $plan, 'activity_code' => 'ACT', 'source_revision' => 2, 'version' => 0, 'assignee_id' => $this->manager->id, 'due_date' => '2026-12-31'])->assertOk();
        $this->assignment = (int) DB::table('work_assignments')->where('plan_id', $plan)->value('id');
    }

    private function url(): string
    {
        return '/api/delivery/assignments/'.$this->assignment.'/work-items';
    }

    private function add(float $points = 1, ?User $assignee = null, ?string $url = null): int
    {
        $url ??= $this->url();
        $state = $this->getJson($url)->assertOk()->json();
        $this->postJson($url, ['version' => $state['version'], 'action' => 'add', 'reason' => 'New request received during the year.',
            'title' => 'Network support '.($state['version']), 'assignee_id' => ($assignee ?? $this->worker)->id,
            'points' => $points, 'due_date' => '2026-12-01', 'instructions' => 'Resolve the issue and attach verification evidence.'])->assertOk();

        return (int) DB::table('delivery_tasks')->latest('id')->value('id');
    }

    public function test_work_can_be_added_after_approval_with_automatic_weights_and_immutable_monthly_snapshot(): void
    {
        $this->actingAs($this->manager);
        $first = $this->add();
        $this->assertDatabaseHas('delivery_tasks', ['id' => $first, 'weight' => 1, 'work_points' => 1]);
        $this->actingAs($this->worker)->postJson('/api/delivery/tasks/'.$first.'/submit', ['version' => DB::table('delivery_tasks')->where('id', $first)->value('version'), 'evidence' => 'Connectivity verified and incident resolved.'])->assertOk();
        $submission = DB::table('task_submissions')->where('task_id', $first)->value('id');
        $this->actingAs($this->manager)->postJson('/api/delivery/submissions/'.$submission.'/review', ['version' => DB::table('delivery_tasks')->where('id', $first)->value('version'), 'decision' => 'approved'])->assertOk();
        $second = $this->add(3, $this->other);
        $this->assertDatabaseHas('delivery_tasks', ['id' => $first, 'status' => 'approved', 'confirmed_progress' => 100, 'weight' => .25]);
        $this->assertDatabaseHas('delivery_tasks', ['id' => $second, 'weight' => .75]);
        $this->assertDatabaseHas('work_assignments', ['id' => $this->assignment, 'confirmed_progress' => 25]);
        $version = $this->getJson($this->url())->json('version');
        $this->postJson($this->url(), ['version' => $version, 'action' => 'close_period', 'period' => '2026-11', 'reason' => 'Monthly review complete.'])->assertOk();
        $snapshot = DB::table('delivery_work_periods')->value('snapshot');
        $this->add(1);
        $this->assertDatabaseHas('work_assignments', ['id' => $this->assignment, 'confirmed_progress' => 20]);
        $this->assertSame($snapshot, DB::table('delivery_work_periods')->value('snapshot'));
        $this->getJson($this->url())->assertOk()->assertJsonPath('periods.0.snapshot.confirmed_progress', 25)->assertJsonPath('periods.0.snapshot.approved_count', 1);
        $this->assertDatabaseHas('task_submissions', ['id' => $submission, 'decision' => 'approved']);
        $this->assertDatabaseHas('admin_activity', ['action' => 'work.item_add']);
        $this->assertDatabaseHas('admin_activity', ['action' => 'work.period_closed']);
        $this->assertEquals(1, DB::table('performance_plan_items')->where('code', 'ACT')->value('weight'));
    }

    public function test_points_rounding_edit_cancellation_and_optimistic_locking_preserve_a_balanced_allocation(): void
    {
        $this->actingAs($this->manager);
        $first = $this->add();
        $this->add();
        $this->add();
        $this->assertEquals(1, DB::table('delivery_tasks')->where('is_active', true)->sum('weight'));
        $state = $this->getJson($this->url())->json();
        $this->postJson($this->url(), ['version' => $state['version'] - 1, 'action' => 'cancel', 'task_id' => $first, 'reason' => 'Wrong request.'])->assertConflict();
        $this->postJson($this->url(), ['version' => $state['version'], 'action' => 'edit', 'task_id' => $first, 'reason' => 'Reviewed effort estimate.',
            'title' => 'Large network repair', 'assignee_id' => $this->worker->id, 'points' => 3, 'due_date' => '2026-12-01'])->assertOk();
        $this->assertDatabaseHas('delivery_tasks', ['id' => $first, 'weight' => .6]);
        $this->postJson($this->url(), ['version' => $this->getJson($this->url())->json('version'), 'action' => 'cancel', 'task_id' => $first, 'reason' => 'Request withdrawn before work started.'])->assertOk();
        $this->assertDatabaseHas('delivery_tasks', ['id' => $first, 'is_active' => false]);
        $this->assertEquals(1, DB::table('delivery_tasks')->where('is_active', true)->sum('weight'));
        $this->assertDatabaseHas('admin_activity', ['action' => 'work.item_cancel']);
        $this->actingAs($this->manager)->putJson('/api/delivery/assignments/'.$this->assignment.'/tasks', ['version' => $this->getJson($this->url())->json('version'),
            'tasks' => [['title' => 'Overwrite', 'assignee_id' => $this->worker->id, 'weight' => 1]]])->assertConflict();
    }

    public function test_employees_unrelated_users_and_invalid_owners_cannot_manage_or_reweight_ongoing_work(): void
    {
        $this->actingAs($this->worker)->getJson($this->url())->assertForbidden();
        $this->postJson($this->url(), ['version' => 1, 'action' => 'add', 'reason' => 'Attempt', 'title' => 'Unauthorised', 'assignee_id' => $this->worker->id, 'points' => 1, 'due_date' => '2026-12-01'])->assertForbidden();
        $this->actingAs($this->manager);
        $this->postJson($this->url(), ['version' => 1, 'action' => 'add', 'reason' => 'Request', 'title' => 'Invalid owner', 'assignee_id' => $this->editor->id, 'points' => 1, 'due_date' => '2026-12-01'])->assertUnprocessable();
        $this->postJson($this->url(), ['version' => 1, 'action' => 'add', 'reason' => 'Request', 'title' => 'Invalid points', 'assignee_id' => $this->worker->id, 'points' => 0, 'due_date' => '2026-12-01'])->assertUnprocessable();
        $first = $this->add();
        $this->actingAs($this->worker)->putJson('/api/delivery/tasks/'.$first.'/progress', ['version' => DB::table('delivery_tasks')->where('id', $first)->value('version'), 'reported_progress' => 50, 'progress_note' => 'Work started.'])->assertOk();
        $this->actingAs($this->manager)->postJson($this->url(), ['version' => $this->getJson($this->url())->json('version'), 'action' => 'cancel', 'task_id' => $first, 'reason' => 'Try to cancel started work.'])->assertConflict();
        $this->add();
        $this->assertDatabaseHas('delivery_tasks', ['id' => $first, 'reported_progress' => 50]);
    }

    public function test_nested_manager_branch_accepts_new_work_and_editor_permissions_remain_scoped(): void
    {
        $childManager = User::factory()->create(['system_role' => 'member', 'is_active' => true]);
        DB::table('department_memberships')->insert(['user_id' => $childManager->id, 'department_id' => $this->department, 'responsibility' => 'manager']);
        DB::table('reporting_relationships')->insert(['user_id' => $childManager->id, 'manager_id' => $this->manager->id, 'department_id' => $this->department]);
        $this->actingAs($this->manager);
        $branch = $this->add(1, $childManager);
        $url = '/api/delivery/tasks/'.$branch.'/work-items';
        $this->actingAs($childManager);
        $this->add(2, $childManager, $url);
        $this->getJson($url)->assertOk()->assertJsonCount(1, 'tasks');
        $this->actingAs($this->manager)->getJson($url)->assertForbidden();
        $this->add(1);
        $this->assertDatabaseHas('delivery_tasks', ['id' => $branch, 'weight' => .5]);
        $this->actingAs($this->editor)->getJson('/api/planning/work/tasks/'.$branch.'/work-items')->assertOk();
        DB::table('department_memberships')->where('user_id', $this->editor->id)->delete();
        $this->getJson('/api/planning/work/tasks/'.$branch.'/work-items')->assertForbidden();
    }

    public function test_legacy_allocation_conversion_preserves_progress_and_employee_branch_view_is_read_only(): void
    {
        $this->actingAs($this->manager)->putJson('/api/delivery/assignments/'.$this->assignment.'/tasks', ['version' => 1, 'tasks' => [
            ['title' => 'Existing repair', 'assignee_id' => $this->worker->id, 'weight' => .7],
            ['title' => 'Existing verification', 'assignee_id' => $this->other->id, 'weight' => .3],
        ]])->assertOk();
        $first = DB::table('delivery_tasks')->where('assignment_id', $this->assignment)->orderBy('id')->first();
        $this->actingAs($this->worker)->putJson('/api/delivery/tasks/'.$first->id.'/progress', ['version' => 1, 'reported_progress' => 50, 'progress_note' => 'Half completed.'])->assertOk();
        $this->actingAs($this->manager);
        $this->add(100);
        $this->assertDatabaseHas('delivery_tasks', ['id' => $first->id, 'work_points' => 70, 'weight' => .35, 'reported_progress' => 50]);
        $unstarted = DB::table('delivery_tasks')->where('title', 'Existing verification')->first();
        $this->actingAs($this->editor);
        $this->add(1, $this->other, '/api/planning/work/tasks/'.$unstarted->id.'/work-items');
        $url = '/api/delivery/tasks/'.$unstarted->id.'/work-items';
        $state = $this->actingAs($this->other)->getJson($url)->assertOk()->assertJsonPath('can_manage', false)->json();
        $this->postJson($url, ['version' => $state['version'], 'action' => 'add', 'reason' => 'Employee cannot divide work.',
            'title' => 'Bypass attempt', 'assignee_id' => $this->other->id, 'points' => 1, 'due_date' => '2026-12-01'])->assertForbidden();
    }
}
