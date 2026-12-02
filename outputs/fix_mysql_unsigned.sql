USE `cpstl_kpi`;

SET FOREIGN_KEY_CHECKS = 0;

-- Step 1: Drop existing foreign keys

ALTER TABLE `admin_activity`
  DROP FOREIGN KEY `admin_activity_actor_id_foreign`;

ALTER TABLE `appraisal_snapshots`
  DROP FOREIGN KEY `appraisal_snapshots_department_id_foreign`,
  DROP FOREIGN KEY `appraisal_snapshots_frozen_by_foreign`;

ALTER TABLE `assignment_co_owners`
  DROP FOREIGN KEY `assignment_co_owners_task_id_foreign`,
  DROP FOREIGN KEY `assignment_co_owners_user_id_foreign`,
  DROP FOREIGN KEY `assignment_co_owners_work_assignment_id_foreign`;

ALTER TABLE `delivery_tasks`
  DROP FOREIGN KEY `delivery_tasks_assignee_id_foreign`,
  DROP FOREIGN KEY `delivery_tasks_assignment_id_foreign`,
  DROP FOREIGN KEY `delivery_tasks_manager_id_foreign`,
  DROP FOREIGN KEY `delivery_tasks_parent_task_id_foreign`,
  DROP FOREIGN KEY `delivery_tasks_reviewer_id_foreign`;

ALTER TABLE `delivery_work_periods`
  DROP FOREIGN KEY `delivery_work_periods_assignment_id_foreign`,
  DROP FOREIGN KEY `delivery_work_periods_closed_by_foreign`;

ALTER TABLE `department_memberships`
  DROP FOREIGN KEY `department_memberships_department_id_foreign`,
  DROP FOREIGN KEY `department_memberships_user_id_foreign`;

ALTER TABLE `evidence_attachments`
  DROP FOREIGN KEY `evidence_attachments_uploaded_by_foreign`;

ALTER TABLE `extra_work_assignments`
  DROP FOREIGN KEY `extra_work_assignments_assignee_id_foreign`,
  DROP FOREIGN KEY `extra_work_assignments_department_id_foreign`,
  DROP FOREIGN KEY `extra_work_assignments_owner_id_foreign`;

ALTER TABLE `extra_work_submissions`
  DROP FOREIGN KEY `extra_work_submissions_reviewed_by_foreign`,
  DROP FOREIGN KEY `extra_work_submissions_submitted_by_foreign`,
  DROP FOREIGN KEY `extra_work_submissions_task_id_foreign`;

ALTER TABLE `extra_work_tasks`
  DROP FOREIGN KEY `extra_work_tasks_assignee_id_foreign`,
  DROP FOREIGN KEY `extra_work_tasks_assignment_id_foreign`,
  DROP FOREIGN KEY `extra_work_tasks_manager_id_foreign`,
  DROP FOREIGN KEY `extra_work_tasks_parent_task_id_foreign`,
  DROP FOREIGN KEY `extra_work_tasks_reviewer_id_foreign`;

ALTER TABLE `extra_work_versions`
  DROP FOREIGN KEY `extra_work_versions_actor_id_foreign`,
  DROP FOREIGN KEY `extra_work_versions_assignment_id_foreign`;

ALTER TABLE `kpi_alignments`
  DROP FOREIGN KEY `kpi_alignments_child_plan_id_foreign`,
  DROP FOREIGN KEY `kpi_alignments_created_by_foreign`,
  DROP FOREIGN KEY `kpi_alignments_department_id_foreign`,
  DROP FOREIGN KEY `kpi_alignments_parent_plan_id_foreign`;

ALTER TABLE `kpi_delegation_co_owners`
  DROP FOREIGN KEY `kpi_delegation_co_owners_kpi_delegation_id_foreign`,
  DROP FOREIGN KEY `kpi_delegation_co_owners_user_id_foreign`;

ALTER TABLE `kpi_delegations`
  DROP FOREIGN KEY `kpi_delegations_assignee_id_foreign`,
  DROP FOREIGN KEY `kpi_delegations_department_id_foreign`,
  DROP FOREIGN KEY `kpi_delegations_owner_id_foreign`,
  DROP FOREIGN KEY `kpi_delegations_plan_id_foreign`;

ALTER TABLE `kpi_handoff_activities`
  DROP FOREIGN KEY `kpi_handoff_activities_handoff_id_foreign`,
  DROP FOREIGN KEY `kpi_handoff_activities_task_id_foreign`;

ALTER TABLE `kpi_handoffs`
  DROP FOREIGN KEY `kpi_handoffs_assignee_id_foreign`,
  DROP FOREIGN KEY `kpi_handoffs_assigner_id_foreign`,
  DROP FOREIGN KEY `kpi_handoffs_parent_id_foreign`,
  DROP FOREIGN KEY `kpi_handoffs_root_delegation_id_foreign`;

ALTER TABLE `monthly_kpi_reviewers`
  DROP FOREIGN KEY `monthly_kpi_reviewers_plan_id_foreign`,
  DROP FOREIGN KEY `monthly_kpi_reviewers_reviewer_id_foreign`;

ALTER TABLE `monthly_kpi_submissions`
  DROP FOREIGN KEY `monthly_kpi_submissions_plan_id_foreign`,
  DROP FOREIGN KEY `monthly_kpi_submissions_reviewed_by_foreign`,
  DROP FOREIGN KEY `monthly_kpi_submissions_submitted_by_foreign`;

ALTER TABLE `performance_plan_items`
  DROP FOREIGN KEY `performance_plan_items_department_id_foreign`,
  DROP FOREIGN KEY `performance_plan_items_parent_id_foreign`,
  DROP FOREIGN KEY `performance_plan_items_plan_id_foreign`;

ALTER TABLE `performance_plan_versions`
  DROP FOREIGN KEY `performance_plan_versions_actor_id_foreign`,
  DROP FOREIGN KEY `performance_plan_versions_plan_id_foreign`;

ALTER TABLE `performance_plans`
  DROP FOREIGN KEY `performance_plans_created_by_foreign`,
  DROP FOREIGN KEY `performance_plans_owner_id_foreign`;

ALTER TABLE `personal_allocation_versions`
  DROP FOREIGN KEY `personal_allocation_versions_actor_id_foreign`,
  DROP FOREIGN KEY `personal_allocation_versions_allocation_id_foreign`;

ALTER TABLE `personal_allocations`
  DROP FOREIGN KEY `personal_allocations_owner_id_foreign`;

ALTER TABLE `personal_weight_proposals`
  DROP FOREIGN KEY `personal_weight_proposals_actor_id_foreign`,
  DROP FOREIGN KEY `personal_weight_proposals_owner_id_foreign`;

ALTER TABLE `reporting_relationships`
  DROP FOREIGN KEY `reporting_relationships_department_id_foreign`,
  DROP FOREIGN KEY `reporting_relationships_manager_id_foreign`,
  DROP FOREIGN KEY `reporting_relationships_user_id_foreign`;

ALTER TABLE `service_incidents`
  DROP FOREIGN KEY `service_incidents_affected_department_id_foreign`,
  DROP FOREIGN KEY `service_incidents_blocked_task_id_foreign`,
  DROP FOREIGN KEY `service_incidents_decided_by_foreign`,
  DROP FOREIGN KEY `service_incidents_reported_by_foreign`,
  DROP FOREIGN KEY `service_incidents_resolved_by_foreign`,
  DROP FOREIGN KEY `service_incidents_responsible_department_id_foreign`,
  DROP FOREIGN KEY `service_incidents_responsible_user_id_foreign`,
  DROP FOREIGN KEY `service_incidents_target_task_id_foreign`,
  DROP FOREIGN KEY `service_incidents_work_assignment_id_foreign`;

ALTER TABLE `source_documents`
  DROP FOREIGN KEY `source_documents_department_id_foreign`,
  DROP FOREIGN KEY `source_documents_owner_user_id_foreign`,
  DROP FOREIGN KEY `source_documents_plan_id_foreign`,
  DROP FOREIGN KEY `source_documents_task_id_foreign`,
  DROP FOREIGN KEY `source_documents_uploaded_by_foreign`,
  DROP FOREIGN KEY `source_documents_work_assignment_id_foreign`;

ALTER TABLE `task_submissions`
  DROP FOREIGN KEY `task_submissions_reviewed_by_foreign`,
  DROP FOREIGN KEY `task_submissions_submitted_by_foreign`,
  DROP FOREIGN KEY `task_submissions_task_id_foreign`;

ALTER TABLE `work_assignments`
  DROP FOREIGN KEY `work_assignments_assignee_id_foreign`,
  DROP FOREIGN KEY `work_assignments_delegation_id_foreign`,
  DROP FOREIGN KEY `work_assignments_department_id_foreign`,
  DROP FOREIGN KEY `work_assignments_owner_id_foreign`,
  DROP FOREIGN KEY `work_assignments_plan_id_foreign`;

ALTER TABLE `work_change_requests`
  DROP FOREIGN KEY `work_change_requests_assignee_id_foreign`,
  DROP FOREIGN KEY `work_change_requests_department_id_foreign`,
  DROP FOREIGN KEY `work_change_requests_extra_assignment_id_foreign`,
  DROP FOREIGN KEY `work_change_requests_requested_by_foreign`,
  DROP FOREIGN KEY `work_change_requests_reviewer_id_foreign`,
  DROP FOREIGN KEY `work_change_requests_task_id_foreign`;

ALTER TABLE `work_notifications`
  DROP FOREIGN KEY `work_notifications_user_id_foreign`;

ALTER TABLE `work_replacements`
  DROP FOREIGN KEY `work_replacements_extra_assignment_id_foreign`,
  DROP FOREIGN KEY `work_replacements_request_id_foreign`,
  DROP FOREIGN KEY `work_replacements_task_id_foreign`;

-- Step 2: Convert PK/FK BIGINT columns to BIGINT UNSIGNED

ALTER TABLE `admin_activity`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `actor_id` BIGINT UNSIGNED NULL;

ALTER TABLE `appraisal_snapshots`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `department_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `frozen_by` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `assignment_co_owners`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `work_assignment_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `task_id` BIGINT UNSIGNED NULL,
  MODIFY COLUMN `user_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `delivery_tasks`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `assignment_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `manager_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `assignee_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `reviewer_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `parent_task_id` BIGINT UNSIGNED NULL;

ALTER TABLE `delivery_work_periods`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `assignment_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `closed_by` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `department_memberships`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `user_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `department_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `departments`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `evidence_attachments`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `attachable_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `uploaded_by` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `extra_work_assignments`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `owner_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `assignee_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `department_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `extra_work_submissions`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `task_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `submitted_by` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `reviewed_by` BIGINT UNSIGNED NULL;

ALTER TABLE `extra_work_tasks`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `assignment_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `parent_task_id` BIGINT UNSIGNED NULL,
  MODIFY COLUMN `manager_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `assignee_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `reviewer_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `extra_work_versions`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `assignment_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `actor_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `failed_jobs`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `jobs`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `kpi_alignments`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `department_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `parent_plan_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `child_plan_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `created_by` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `kpi_delegation_co_owners`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `kpi_delegation_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `user_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `kpi_delegations`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `plan_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `owner_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `assignee_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `department_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `kpi_handoff_activities`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `handoff_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `task_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `kpi_handoffs`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `root_delegation_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `parent_id` BIGINT UNSIGNED NULL,
  MODIFY COLUMN `assigner_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `assignee_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `monthly_kpi_reviewers`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `plan_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `reviewer_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `monthly_kpi_submissions`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `plan_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `submitted_by` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `reviewed_by` BIGINT UNSIGNED NULL;

ALTER TABLE `performance_plan_items`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `plan_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `parent_id` BIGINT UNSIGNED NULL,
  MODIFY COLUMN `department_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `performance_plan_versions`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `plan_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `actor_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `performance_plans`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `owner_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `created_by` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `personal_allocation_versions`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `allocation_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `actor_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `personal_allocations`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `owner_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `personal_weight_proposals`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `owner_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `actor_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `reporting_relationships`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `department_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `user_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `manager_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `service_incidents`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `reported_by` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `affected_department_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `responsible_department_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `work_assignment_id` BIGINT UNSIGNED NULL,
  MODIFY COLUMN `responsible_user_id` BIGINT UNSIGNED NULL,
  MODIFY COLUMN `blocked_task_id` BIGINT UNSIGNED NULL,
  MODIFY COLUMN `resolved_by` BIGINT UNSIGNED NULL,
  MODIFY COLUMN `decided_by` BIGINT UNSIGNED NULL,
  MODIFY COLUMN `target_task_id` BIGINT UNSIGNED NULL;

ALTER TABLE `sessions`
  MODIFY COLUMN `user_id` BIGINT UNSIGNED NULL;

ALTER TABLE `source_documents`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `plan_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `department_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `work_assignment_id` BIGINT UNSIGNED NULL,
  MODIFY COLUMN `task_id` BIGINT UNSIGNED NULL,
  MODIFY COLUMN `owner_user_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `uploaded_by` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `task_submissions`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `task_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `submitted_by` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `reviewed_by` BIGINT UNSIGNED NULL;

ALTER TABLE `users`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT;

ALTER TABLE `work_assignments`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `plan_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `owner_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `assignee_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `department_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `delegation_id` BIGINT UNSIGNED NULL;

ALTER TABLE `work_change_requests`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `task_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `extra_assignment_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `requested_by` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `reviewer_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `assignee_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `department_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `work_notifications`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `user_id` BIGINT UNSIGNED NOT NULL;

ALTER TABLE `work_replacements`
  MODIFY COLUMN `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  MODIFY COLUMN `request_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `task_id` BIGINT UNSIGNED NOT NULL,
  MODIFY COLUMN `extra_assignment_id` BIGINT UNSIGNED NOT NULL;

-- Step 3: Re-add all foreign keys

ALTER TABLE `admin_activity`
  ADD CONSTRAINT `admin_activity_actor_id_foreign` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `appraisal_snapshots`
  ADD CONSTRAINT `appraisal_snapshots_department_id_foreign` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `appraisal_snapshots_frozen_by_foreign` FOREIGN KEY (`frozen_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `assignment_co_owners`
  ADD CONSTRAINT `assignment_co_owners_task_id_foreign` FOREIGN KEY (`task_id`) REFERENCES `delivery_tasks` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `assignment_co_owners_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `assignment_co_owners_work_assignment_id_foreign` FOREIGN KEY (`work_assignment_id`) REFERENCES `work_assignments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `delivery_tasks`
  ADD CONSTRAINT `delivery_tasks_assignee_id_foreign` FOREIGN KEY (`assignee_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `delivery_tasks_assignment_id_foreign` FOREIGN KEY (`assignment_id`) REFERENCES `work_assignments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `delivery_tasks_manager_id_foreign` FOREIGN KEY (`manager_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `delivery_tasks_parent_task_id_foreign` FOREIGN KEY (`parent_task_id`) REFERENCES `delivery_tasks` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `delivery_tasks_reviewer_id_foreign` FOREIGN KEY (`reviewer_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `delivery_work_periods`
  ADD CONSTRAINT `delivery_work_periods_assignment_id_foreign` FOREIGN KEY (`assignment_id`) REFERENCES `work_assignments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `delivery_work_periods_closed_by_foreign` FOREIGN KEY (`closed_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `department_memberships`
  ADD CONSTRAINT `department_memberships_department_id_foreign` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `department_memberships_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `evidence_attachments`
  ADD CONSTRAINT `evidence_attachments_uploaded_by_foreign` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `extra_work_assignments`
  ADD CONSTRAINT `extra_work_assignments_assignee_id_foreign` FOREIGN KEY (`assignee_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `extra_work_assignments_department_id_foreign` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `extra_work_assignments_owner_id_foreign` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `extra_work_submissions`
  ADD CONSTRAINT `extra_work_submissions_reviewed_by_foreign` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `extra_work_submissions_submitted_by_foreign` FOREIGN KEY (`submitted_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `extra_work_submissions_task_id_foreign` FOREIGN KEY (`task_id`) REFERENCES `extra_work_tasks` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `extra_work_tasks`
  ADD CONSTRAINT `extra_work_tasks_assignee_id_foreign` FOREIGN KEY (`assignee_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `extra_work_tasks_assignment_id_foreign` FOREIGN KEY (`assignment_id`) REFERENCES `extra_work_assignments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `extra_work_tasks_manager_id_foreign` FOREIGN KEY (`manager_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `extra_work_tasks_parent_task_id_foreign` FOREIGN KEY (`parent_task_id`) REFERENCES `extra_work_tasks` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `extra_work_tasks_reviewer_id_foreign` FOREIGN KEY (`reviewer_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `extra_work_versions`
  ADD CONSTRAINT `extra_work_versions_actor_id_foreign` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `extra_work_versions_assignment_id_foreign` FOREIGN KEY (`assignment_id`) REFERENCES `extra_work_assignments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `kpi_alignments`
  ADD CONSTRAINT `kpi_alignments_child_plan_id_foreign` FOREIGN KEY (`child_plan_id`) REFERENCES `performance_plans` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `kpi_alignments_created_by_foreign` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `kpi_alignments_department_id_foreign` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `kpi_alignments_parent_plan_id_foreign` FOREIGN KEY (`parent_plan_id`) REFERENCES `performance_plans` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `kpi_delegation_co_owners`
  ADD CONSTRAINT `kpi_delegation_co_owners_kpi_delegation_id_foreign` FOREIGN KEY (`kpi_delegation_id`) REFERENCES `kpi_delegations` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `kpi_delegation_co_owners_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `kpi_delegations`
  ADD CONSTRAINT `kpi_delegations_assignee_id_foreign` FOREIGN KEY (`assignee_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `kpi_delegations_department_id_foreign` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `kpi_delegations_owner_id_foreign` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `kpi_delegations_plan_id_foreign` FOREIGN KEY (`plan_id`) REFERENCES `performance_plans` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `kpi_handoff_activities`
  ADD CONSTRAINT `kpi_handoff_activities_handoff_id_foreign` FOREIGN KEY (`handoff_id`) REFERENCES `kpi_handoffs` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `kpi_handoff_activities_task_id_foreign` FOREIGN KEY (`task_id`) REFERENCES `delivery_tasks` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `kpi_handoffs`
  ADD CONSTRAINT `kpi_handoffs_assignee_id_foreign` FOREIGN KEY (`assignee_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `kpi_handoffs_assigner_id_foreign` FOREIGN KEY (`assigner_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `kpi_handoffs_parent_id_foreign` FOREIGN KEY (`parent_id`) REFERENCES `kpi_handoffs` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `kpi_handoffs_root_delegation_id_foreign` FOREIGN KEY (`root_delegation_id`) REFERENCES `kpi_delegations` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `monthly_kpi_reviewers`
  ADD CONSTRAINT `monthly_kpi_reviewers_plan_id_foreign` FOREIGN KEY (`plan_id`) REFERENCES `performance_plans` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `monthly_kpi_reviewers_reviewer_id_foreign` FOREIGN KEY (`reviewer_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `monthly_kpi_submissions`
  ADD CONSTRAINT `monthly_kpi_submissions_plan_id_foreign` FOREIGN KEY (`plan_id`) REFERENCES `performance_plans` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `monthly_kpi_submissions_reviewed_by_foreign` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `monthly_kpi_submissions_submitted_by_foreign` FOREIGN KEY (`submitted_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `performance_plan_items`
  ADD CONSTRAINT `performance_plan_items_department_id_foreign` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `performance_plan_items_parent_id_foreign` FOREIGN KEY (`parent_id`) REFERENCES `performance_plan_items` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `performance_plan_items_plan_id_foreign` FOREIGN KEY (`plan_id`) REFERENCES `performance_plans` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `performance_plan_versions`
  ADD CONSTRAINT `performance_plan_versions_actor_id_foreign` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `performance_plan_versions_plan_id_foreign` FOREIGN KEY (`plan_id`) REFERENCES `performance_plans` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `performance_plans`
  ADD CONSTRAINT `performance_plans_created_by_foreign` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `performance_plans_owner_id_foreign` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `personal_allocation_versions`
  ADD CONSTRAINT `personal_allocation_versions_actor_id_foreign` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `personal_allocation_versions_allocation_id_foreign` FOREIGN KEY (`allocation_id`) REFERENCES `personal_allocations` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `personal_allocations`
  ADD CONSTRAINT `personal_allocations_owner_id_foreign` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `personal_weight_proposals`
  ADD CONSTRAINT `personal_weight_proposals_actor_id_foreign` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `personal_weight_proposals_owner_id_foreign` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `reporting_relationships`
  ADD CONSTRAINT `reporting_relationships_department_id_foreign` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `reporting_relationships_manager_id_foreign` FOREIGN KEY (`manager_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `reporting_relationships_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `service_incidents`
  ADD CONSTRAINT `service_incidents_affected_department_id_foreign` FOREIGN KEY (`affected_department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `service_incidents_blocked_task_id_foreign` FOREIGN KEY (`blocked_task_id`) REFERENCES `delivery_tasks` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `service_incidents_decided_by_foreign` FOREIGN KEY (`decided_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `service_incidents_reported_by_foreign` FOREIGN KEY (`reported_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `service_incidents_resolved_by_foreign` FOREIGN KEY (`resolved_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `service_incidents_responsible_department_id_foreign` FOREIGN KEY (`responsible_department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `service_incidents_responsible_user_id_foreign` FOREIGN KEY (`responsible_user_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `service_incidents_target_task_id_foreign` FOREIGN KEY (`target_task_id`) REFERENCES `delivery_tasks` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `service_incidents_work_assignment_id_foreign` FOREIGN KEY (`work_assignment_id`) REFERENCES `work_assignments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `source_documents`
  ADD CONSTRAINT `source_documents_department_id_foreign` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `source_documents_owner_user_id_foreign` FOREIGN KEY (`owner_user_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `source_documents_plan_id_foreign` FOREIGN KEY (`plan_id`) REFERENCES `performance_plans` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `source_documents_task_id_foreign` FOREIGN KEY (`task_id`) REFERENCES `delivery_tasks` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `source_documents_uploaded_by_foreign` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `source_documents_work_assignment_id_foreign` FOREIGN KEY (`work_assignment_id`) REFERENCES `work_assignments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `task_submissions`
  ADD CONSTRAINT `task_submissions_reviewed_by_foreign` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `task_submissions_submitted_by_foreign` FOREIGN KEY (`submitted_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `task_submissions_task_id_foreign` FOREIGN KEY (`task_id`) REFERENCES `delivery_tasks` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `work_assignments`
  ADD CONSTRAINT `work_assignments_assignee_id_foreign` FOREIGN KEY (`assignee_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `work_assignments_delegation_id_foreign` FOREIGN KEY (`delegation_id`) REFERENCES `kpi_delegations` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `work_assignments_department_id_foreign` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `work_assignments_owner_id_foreign` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `work_assignments_plan_id_foreign` FOREIGN KEY (`plan_id`) REFERENCES `performance_plans` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `work_change_requests`
  ADD CONSTRAINT `work_change_requests_assignee_id_foreign` FOREIGN KEY (`assignee_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `work_change_requests_department_id_foreign` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `work_change_requests_extra_assignment_id_foreign` FOREIGN KEY (`extra_assignment_id`) REFERENCES `extra_work_assignments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `work_change_requests_requested_by_foreign` FOREIGN KEY (`requested_by`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `work_change_requests_reviewer_id_foreign` FOREIGN KEY (`reviewer_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `work_change_requests_task_id_foreign` FOREIGN KEY (`task_id`) REFERENCES `delivery_tasks` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `work_notifications`
  ADD CONSTRAINT `work_notifications_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `work_replacements`
  ADD CONSTRAINT `work_replacements_extra_assignment_id_foreign` FOREIGN KEY (`extra_assignment_id`) REFERENCES `extra_work_assignments` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `work_replacements_request_id_foreign` FOREIGN KEY (`request_id`) REFERENCES `work_change_requests` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION,
  ADD CONSTRAINT `work_replacements_task_id_foreign` FOREIGN KEY (`task_id`) REFERENCES `delivery_tasks` (`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

SET FOREIGN_KEY_CHECKS = 1;
