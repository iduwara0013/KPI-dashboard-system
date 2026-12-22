<?php

use App\Http\Controllers\AdminController;
use App\Http\Controllers\AnalyticsController;
use App\Http\Controllers\AppraisalReportController;
use App\Http\Controllers\DeliveryController;
use App\Http\Controllers\EvidenceAttachmentController;
use App\Http\Controllers\ExcelPlanImportController;
use App\Http\Controllers\ExtraWorkController;
use App\Http\Controllers\HofWorkController;
use App\Http\Controllers\KpiAlignmentController;
use App\Http\Controllers\KpiAssignmentController;
use App\Http\Controllers\KpiHandoffController;
use App\Http\Controllers\MdDashboardController;
use App\Http\Controllers\MonthlyKpiResultController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\OngoingWorkController;
use App\Http\Controllers\OrganizationChartController;
use App\Http\Controllers\PerformanceAppraisalController;
use App\Http\Controllers\PerformancePlanController;
use App\Http\Controllers\PersonalAllocationController;
use App\Http\Controllers\PlanWorkController;
use App\Http\Controllers\ProfilePhotoController;
use App\Http\Controllers\ScorecardController;
use App\Http\Controllers\ServiceIncidentController;
use App\Http\Controllers\SessionController;
use App\Http\Controllers\SourceDocumentController;
use App\Http\Controllers\TvDisplayController;
use App\Http\Controllers\WorkChangeController;
use App\Http\Middleware\EnforceExecutiveReadOnly;
use App\Http\Middleware\EnsureWorkspaceIdentity;
use App\Http\Middleware\NormalizeJsonIdentifiers;
use App\Http\Middleware\RequireAdminAccess;
use App\Http\Middleware\RequireDeliveryAccess;
use App\Http\Middleware\RequireFeatureAccess;
use App\Http\Middleware\RequirePlanningAccess;
use App\Http\Middleware\RequireSystemAdmin;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return response()->json(['application' => 'CPSTL Performance Management API', 'status' => 'ok']);
});

Route::prefix('api')->middleware([EnsureWorkspaceIdentity::class, EnforceExecutiveReadOnly::class, NormalizeJsonIdentifiers::class])->group(function () {
    Route::get('/session', [SessionController::class, 'show']);
    Route::get('/organization-chart', [OrganizationChartController::class, 'show'])->middleware('auth');
    Route::get('/display/workspace', [TvDisplayController::class, 'workspace'])->middleware(['auth', RequireFeatureAccess::class.':tv_display']);
    Route::middleware('auth')->group(function () {
        Route::get('/users/{user}/avatar', [ProfilePhotoController::class, 'show'])->whereNumber('user');
        Route::post('/profile/avatar', [ProfilePhotoController::class, 'uploadSelf'])->middleware('throttle:30,1');
        Route::delete('/profile/avatar', [ProfilePhotoController::class, 'removeSelf'])->middleware('throttle:30,1');
        Route::post('/notifications/{notification}/archive', [NotificationController::class, 'archive'])->whereNumber('notification');
        Route::get('/notifications', [NotificationController::class, 'index']);
        Route::post('/notifications/read-all', [NotificationController::class, 'read']);
        Route::post('/notifications/{notification}/read', [NotificationController::class, 'read'])->whereNumber('notification');
    });
    Route::get('/md/workspace', [MdDashboardController::class, 'workspace'])->middleware('auth');
    Route::middleware('auth')->prefix('kpi-alignments')->group(function () {
        Route::get('/workspace', [KpiAlignmentController::class, 'workspace']);
        Route::post('/sync', [KpiAlignmentController::class, 'sync'])->middleware('throttle:30,1');
        Route::delete('/{alignment}', [KpiAlignmentController::class, 'destroy'])->whereNumber('alignment')->middleware('throttle:30,1');
        Route::get('/trace', [KpiAlignmentController::class, 'trace']);
    });
    Route::middleware(['auth', RequireFeatureAccess::class.':monthly_kpi'])->prefix('kpi-results')->group(function () {
        Route::get('/workspace', [MonthlyKpiResultController::class, 'workspace']);
        Route::post('/submit', [MonthlyKpiResultController::class, 'submit'])->middleware('throttle:30,1');
        Route::post('/review', [MonthlyKpiResultController::class, 'review'])->middleware('throttle:30,1');
    });
    Route::post('/login', [SessionController::class, 'login'])->middleware('throttle:login-ip');
    Route::post('/logout', [SessionController::class, 'logout'])->middleware('auth');
    Route::post('/password/change', [SessionController::class, 'changePassword'])->middleware(['auth', 'throttle:5,1']);
    Route::middleware('auth')->prefix('work-changes')->group(function () {
        Route::get('/workspace', [WorkChangeController::class, 'workspace']);
        Route::post('/', [WorkChangeController::class, 'store'])->middleware('throttle:30,1');
        Route::post('/{change}/decide', [WorkChangeController::class, 'decide'])->whereNumber('change')->middleware('throttle:30,1');
        Route::post('/{change}/cancel', [WorkChangeController::class, 'cancel'])->whereNumber('change')->middleware('throttle:30,1');
    });
    Route::middleware('auth')->prefix('allocations')->group(function () {
        Route::get('/workspace', [PersonalAllocationController::class, 'workspace']);
        Route::get('/people/{owner}/{year}', [PersonalAllocationController::class, 'show'])->whereNumber(['owner', 'year']);
        Route::post('/draft', [PersonalAllocationController::class, 'save'])->middleware('throttle:30,1');
        Route::post('/{allocation}/publish', [PersonalAllocationController::class, 'publish'])->whereNumber('allocation')->middleware('throttle:30,1');
    });
    Route::middleware(['auth', RequireFeatureAccess::class.':scorecard'])->get('/scorecard/{owner}/{year}', [ScorecardController::class, 'show'])->whereNumber(['owner', 'year']);
    Route::middleware('auth')->prefix('appraisals')->group(function () {
        Route::get('/{owner}/{year}', [PerformanceAppraisalController::class, 'show'])->whereNumber(['owner', 'year']);
        Route::put('/{owner}/{year}', [PerformanceAppraisalController::class, 'save'])->whereNumber(['owner', 'year'])->middleware('throttle:30,1');
    });
    Route::middleware('auth')->get('/analytics/yoy', [AnalyticsController::class, 'yoy']);
    Route::middleware('auth')->get('/attachments/{attachment}', [EvidenceAttachmentController::class, 'download'])->whereNumber('attachment');
    Route::middleware(['auth', RequireFeatureAccess::class.':documents'])->prefix('evaluation-documents')->group(function () {
        Route::get('/workspace', [SourceDocumentController::class, 'workspace']);
        Route::get('/assignments/{assignment}', [SourceDocumentController::class, 'forAssignment'])->whereNumber('assignment');
        Route::post('/upload', [SourceDocumentController::class, 'upload'])->middleware('throttle:30,1');
        Route::get('/{document}/download', [SourceDocumentController::class, 'download'])->whereNumber('document');
        Route::delete('/{document}', [SourceDocumentController::class, 'destroy'])->whereNumber('document')->middleware('throttle:30,1');
        Route::get('/export/person/{owner}/{year}', [SourceDocumentController::class, 'exportPersonZip'])->whereNumber(['owner', 'year']);
        Route::get('/export/team/{year}', [SourceDocumentController::class, 'exportTeamZip'])->whereNumber('year');
    });
    Route::middleware(['auth', RequireFeatureAccess::class.':incidents'])->prefix('incidents')->group(function () {
        Route::get('/workspace', [ServiceIncidentController::class, 'workspace']);
        Route::post('/report', [ServiceIncidentController::class, 'report'])->middleware('throttle:30,1');
        Route::post('/{incident}/acknowledge', [ServiceIncidentController::class, 'acknowledge'])->whereNumber('incident')->middleware('throttle:30,1');
        Route::post('/{incident}/resolve', [ServiceIncidentController::class, 'resolve'])->whereNumber('incident')->middleware('throttle:30,1');
        Route::post('/{incident}/dispute', [ServiceIncidentController::class, 'dispute'])->whereNumber('incident')->middleware('throttle:30,1');
        Route::post('/{incident}/deduction', [ServiceIncidentController::class, 'decideDeduction'])->whereNumber('incident')->middleware('throttle:30,1');
        Route::post('/direct-deduction', [ServiceIncidentController::class, 'directDeduction'])->middleware('throttle:30,1');
    });
    Route::middleware('auth')->prefix('reports')->group(function () {
        Route::get('/department/{department}/{year}', [AppraisalReportController::class, 'departmentSummary'])->whereNumber(['department', 'year']);
        Route::post('/appraisals/freeze', [AppraisalReportController::class, 'freeze'])->middleware('throttle:30,1');
        Route::get('/appraisals/{snapshot}', [AppraisalReportController::class, 'showSnapshot'])->whereNumber('snapshot');
    });
    Route::middleware(['auth', RequireFeatureAccess::class.':extra_work'])->prefix('extra-work')->group(function () {
        Route::get('/workspace', [ExtraWorkController::class, 'workspace']);
        Route::post('/assignments', [ExtraWorkController::class, 'assign'])->middleware('throttle:30,1');
        Route::get('/assignments/{assignment}/history', [ExtraWorkController::class, 'history'])->whereNumber('assignment');
        Route::put('/assignments/{assignment}/weight', [ExtraWorkController::class, 'approveWeight'])->whereNumber('assignment')->middleware('throttle:30,1');
        Route::put('/tasks/{task}/progress', [ExtraWorkController::class, 'progress'])->whereNumber('task')->middleware('throttle:30,1');
        Route::put('/tasks/{task}/tasks', [ExtraWorkController::class, 'breakdown'])->whereNumber('task')->middleware('throttle:30,1');
        Route::put('/tasks/{task}/deadline', [ExtraWorkController::class, 'extendDeadline'])->whereNumber('task')->middleware('throttle:30,1');
        Route::post('/tasks/{task}/submit', [ExtraWorkController::class, 'submit'])->whereNumber('task')->middleware('throttle:30,1');
        Route::post('/submissions/{submission}/review', [ExtraWorkController::class, 'review'])->whereNumber('submission')->middleware('throttle:30,1');
    });
    Route::middleware(['auth', RequireDeliveryAccess::class])->prefix('delivery')->group(function () {
        Route::get('/workspace', [DeliveryController::class, 'workspace']);
        Route::get('/assignments/{assignment}/work-items', [OngoingWorkController::class, 'show'])->whereNumber('assignment');
        Route::post('/assignments/{assignment}/work-items', [OngoingWorkController::class, 'save'])->whereNumber('assignment')->middleware('throttle:30,1');
        Route::get('/tasks/{task}/work-items', [OngoingWorkController::class, 'showTask'])->whereNumber('task');
        Route::post('/tasks/{task}/work-items', [OngoingWorkController::class, 'saveTask'])->whereNumber('task')->middleware('throttle:30,1');
        Route::post('/kpi-handoffs', [KpiHandoffController::class, 'assign'])->middleware('throttle:30,1');
        Route::post('/kpi-handoffs/{handoff}', [KpiHandoffController::class, 'change'])->whereNumber('handoff')->middleware('throttle:30,1');
        Route::post('/personal-plan/start', [DeliveryController::class, 'startPersonalWork'])->middleware('throttle:30,1');
        Route::post('/personal-plan/start-all', [DeliveryController::class, 'startAllPersonalWork'])->middleware('throttle:30,1');
        Route::post('/assignments/{assignment}/co-owners', [DeliveryController::class, 'assignCoOwners'])->whereNumber('assignment')->middleware('throttle:30,1');
        Route::put('/assignments/{assignment}/tasks', [DeliveryController::class, 'breakdown'])->whereNumber('assignment')->middleware('throttle:30,1');
        Route::put('/tasks/{task}/deadline', [DeliveryController::class, 'extendDeadline'])->whereNumber('task')->middleware('throttle:30,1');
        Route::put('/tasks/{task}/progress', [DeliveryController::class, 'progress'])->whereNumber('task')->middleware('throttle:30,1');
        Route::put('/tasks/{task}/tasks', [DeliveryController::class, 'breakdownTask'])->whereNumber('task')->middleware('throttle:30,1');
        Route::post('/tasks/{task}/submit', [DeliveryController::class, 'submit'])->whereNumber('task')->middleware('throttle:30,1');
        Route::post('/tasks/{task}/supervisor-score', [DeliveryController::class, 'supervisorScore'])->whereNumber('task')->middleware('throttle:30,1');
        Route::post('/submissions/{submission}/review', [DeliveryController::class, 'review'])->whereNumber('submission')->middleware('throttle:30,1');
    });
    Route::middleware('auth')->prefix('hof')->group(function () {
        Route::get('/workspace', [HofWorkController::class, 'workspace']);
        Route::post('/assignments', [HofWorkController::class, 'assign'])->middleware('throttle:30,1');
        Route::post('/kpi-assignments', [KpiAssignmentController::class, 'assign'])->middleware('throttle:30,1');
        Route::post('/kpa-assignments', [KpiAssignmentController::class, 'assignKpa'])->middleware('throttle:30,1');
        Route::put('/assignments/{assignment}/progress', [HofWorkController::class, 'progress'])->whereNumber('assignment')->middleware('throttle:30,1');
    });
    Route::middleware(['auth', RequirePlanningAccess::class])->prefix('planning')->group(function () {
        Route::get('/work', [PlanWorkController::class, 'workspace']);
        Route::get('/work/assignments/{assignment}/work-items', [OngoingWorkController::class, 'show'])->whereNumber('assignment');
        Route::post('/work/assignments/{assignment}/work-items', [OngoingWorkController::class, 'save'])->whereNumber('assignment')->middleware('throttle:30,1');
        Route::get('/work/tasks/{task}/work-items', [OngoingWorkController::class, 'showTask'])->whereNumber('task');
        Route::post('/work/tasks/{task}/work-items', [OngoingWorkController::class, 'saveTask'])->whereNumber('task')->middleware('throttle:30,1');
        Route::post('/work/assignments', [HofWorkController::class, 'assign'])->middleware('throttle:30,1');
        Route::post('/work/kpi-assignments', [KpiAssignmentController::class, 'assign'])->middleware('throttle:30,1');
        Route::post('/work/kpa-assignments', [KpiAssignmentController::class, 'assignKpa'])->middleware('throttle:30,1');
        Route::post('/work/kpi-handoffs/{handoff}', [KpiHandoffController::class, 'change'])->whereNumber('handoff')->middleware('throttle:30,1');
        Route::put('/work/assignments/{assignment}/tasks', [DeliveryController::class, 'breakdown'])->whereNumber('assignment')->middleware('throttle:30,1');
        Route::put('/work/tasks/{task}/tasks', [DeliveryController::class, 'breakdownTask'])->whereNumber('task')->middleware('throttle:30,1');
        Route::get('/workspace', [PerformancePlanController::class, 'workspace']);
        Route::get('/excel-import/options', [ExcelPlanImportController::class, 'options']);
        Route::post('/excel-import', [ExcelPlanImportController::class, 'import'])->middleware('throttle:30,1');
        Route::get('/plans/{plan}', [PerformancePlanController::class, 'show'])->whereNumber('plan');
        Route::get('/plans/{plan}/deletion', [PerformancePlanController::class, 'deletionPreview'])->whereNumber('plan');
        Route::post('/plans', [PerformancePlanController::class, 'store'])->middleware('throttle:30,1');
        Route::put('/plans/{plan}', [PerformancePlanController::class, 'update'])->whereNumber('plan')->middleware('throttle:30,1');
        Route::delete('/plans/{plan}', [PerformancePlanController::class, 'destroy'])->whereNumber('plan')->middleware('throttle:30,1');
        Route::post('/plans/{plan}/publish', [PerformancePlanController::class, 'publish'])->whereNumber('plan')->middleware('throttle:30,1');
        Route::post('/plans/{plan}/clone', [PerformancePlanController::class, 'clonePlan'])->whereNumber('plan')->middleware('throttle:30,1');
    });
    Route::middleware(['auth', RequireAdminAccess::class])->prefix('admin')->group(function () {
        Route::get('/workspace', [AdminController::class, 'workspace']);
        Route::get('/activity', [AdminController::class, 'activity']);
        Route::patch('/access-matrix/{user}', [AdminController::class, 'toggleAccessMatrix'])->whereNumber('user')->middleware('throttle:30,1');
        Route::put('/departments/{department}/reporting', [AdminController::class, 'saveDepartmentReporting'])->whereNumber('department')->middleware('throttle:30,1');
        Route::post('/users', [AdminController::class, 'saveUser'])->middleware('throttle:30,1');
        Route::put('/users/{user}', [AdminController::class, 'saveUser'])->whereNumber('user')->middleware('throttle:30,1');
        Route::delete('/users/{user}', [AdminController::class, 'removeUser'])->whereNumber('user')->middleware('throttle:30,1');
        Route::post('/users/{user}/avatar', [ProfilePhotoController::class, 'uploadForUser'])->whereNumber('user')->middleware('throttle:30,1');
        Route::delete('/users/{user}/avatar', [ProfilePhotoController::class, 'removeForUser'])->whereNumber('user')->middleware('throttle:30,1');
        Route::middleware(RequireSystemAdmin::class)->group(function () {
            Route::post('/departments', [AdminController::class, 'saveDepartment'])->middleware('throttle:30,1');
            Route::put('/departments/{department}', [AdminController::class, 'saveDepartment'])->whereNumber('department')->middleware('throttle:30,1');
            Route::delete('/departments/{department}', [AdminController::class, 'removeDepartment'])->whereNumber('department')->middleware('throttle:30,1');
        });
    });
});
