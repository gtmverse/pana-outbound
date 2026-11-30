import type { ComponentType } from 'react';

import WelcomeEmail from './welcome';
import OlaiWelcomeEmail from './olai-welcome';
import PasswordResetEmail from './password-reset';
import AccountDeletionOtpEmail from './account-deletion-otp';
import AccountDeletionScheduledEmail from './account-deletion-scheduled';
import AccountDeletionCancelledEmail from './account-deletion-cancelled';
import AccountDeletionExecutedEmail from './account-deletion-executed';
import WorkspaceInviteEmail from './workspace-invite';
import ExhibitorInviteEmail from './exhibitor-invite';
import ExhibitorPasswordResetEmail from './exhibitor-password-reset';
import TicketOrderConfirmationEmail from './ticket-order-confirmation';
import TicketTransferredEmail from './ticket-transferred';
import RefundRequestUpdateEmail from './refund-request-update';
import EventInvitationEmail from './event-invitation';
import OrderRefundedEmail from './order-refunded';
import DomainAccessRequestEmail from './domain-access-request';
import DomainAccessDeclinedEmail from './domain-access-declined';
import OwnershipTransferredNewOwnerEmail from './ownership-transferred-new-owner';
import OwnershipTransferredPreviousOwnerEmail from './ownership-transferred-previous-owner';
import WorkspaceDeletedEmail from './workspace-deleted';
import WorkspaceDeletionScheduledMemberEmail from './workspace-deletion-scheduled-member';
import WorkspaceDeletionScheduledOwnerEmail from './workspace-deletion-scheduled-owner';
import ConnectionFollowUpCustomEmail from './connection-follow-up-custom';
import FormOrganizerNotificationEmail from './form-organizer-notification';
import FormAutoReplyEmail from './form-auto-reply';
import InsightsExportEmail from './insights-export';
import LeadCreatedEmail from './lead-created';
import LeadCreatedInternalEmail from './lead-created-internal';
import LeadAssignedEmail from './lead-assigned';
import LeadStatusChangeEmail from './lead-status-change';
import NotificationAlertEmail from './notification-alert';
import LeadNotificationEmail from './lead-notification';
import NotificationDailyDigestEmail from './notification-daily-digest';

export type EmailTemplateId =
  | 'welcome'
  | 'olai_welcome'
  | 'password_reset'
  | 'account_deletion_otp'
  | 'account_deletion_scheduled'
  | 'account_deletion_cancelled'
  | 'account_deletion_executed'
  | 'workspace_invite'
  | 'exhibitor_invite'
  | 'exhibitor_password_reset'
  | 'ticket_order_confirmation'
  | 'ticket_transferred'
  | 'refund_request_update'
  | 'event_invitation'
  | 'order_refunded'
  | 'domain_access_request'
  | 'domain_access_declined'
  | 'ownership_transferred_new_owner'
  | 'ownership_transferred_previous_owner'
  | 'workspace_deleted'
  | 'workspace_deletion_scheduled_member'
  | 'workspace_deletion_scheduled_owner'
  | 'connection_follow_up_custom'
  | 'form_organizer_notification'
  | 'form_auto_reply'
  | 'insights_export'
  | 'lead_created'
  | 'lead_created_internal'
  | 'lead_assigned'
  | 'lead_status_change'
  | 'notification_alert'
  | 'lead_notification'
  | 'notification_daily_digest';

type Props = Record<string, unknown>;

type SubjectFn = (props: Props) => string;

export interface EmailRegistryEntry {
  component: ComponentType<Props>;
  subject: string | SubjectFn;
}

function s(props: Props, key: string, fallback = ''): string {
  const v = props[key];
  return v == null ? fallback : String(v);
}

export const EMAIL_REGISTRY: Record<EmailTemplateId, EmailRegistryEntry> = {
  welcome: {
    component: WelcomeEmail as ComponentType<Props>,
    subject: (p) => `Welcome to Pana Space, ${s(p, 'name', 'there')}!`,
  },
  olai_welcome: {
    component: OlaiWelcomeEmail as ComponentType<Props>,
    subject: 'Welcome to Pana Olai',
  },
  password_reset: {
    component: PasswordResetEmail as ComponentType<Props>,
    subject: 'Reset your Pana Space password',
  },
  account_deletion_otp: {
    component: AccountDeletionOtpEmail as ComponentType<Props>,
    subject: 'Confirm account deletion',
  },
  account_deletion_scheduled: {
    component: AccountDeletionScheduledEmail as ComponentType<Props>,
    subject: 'Your account deletion is scheduled',
  },
  account_deletion_cancelled: {
    component: AccountDeletionCancelledEmail as ComponentType<Props>,
    subject: 'Account deletion cancelled',
  },
  account_deletion_executed: {
    component: AccountDeletionExecutedEmail as ComponentType<Props>,
    subject: 'Your account has been deleted',
  },
  workspace_invite: {
    component: WorkspaceInviteEmail as ComponentType<Props>,
    subject: (p) => `Invitation: Join ${s(p, 'workspace_name', 'your workspace')} on Pana Space`,
  },
  exhibitor_invite: {
    component: ExhibitorInviteEmail as ComponentType<Props>,
    subject: (p) =>
      `You're invited to the ${s(p, 'exhibitor_name', 'booth')} team at ${s(p, 'event_name', 'the event')}`,
  },
  exhibitor_password_reset: {
    component: ExhibitorPasswordResetEmail as ComponentType<Props>,
    subject: 'Reset your exhibitor password',
  },
  ticket_order_confirmation: {
    component: TicketOrderConfirmationEmail as ComponentType<Props>,
    subject: (p) =>
      p.kind === 'booth'
        ? `Your booth at ${s(p, 'event_name', 'the event')} is booked (${s(p, 'order_number')})`
        : `Your tickets for ${s(p, 'event_name', 'the event')} (${s(p, 'order_number')})`,
  },
  ticket_transferred: {
    component: TicketTransferredEmail as ComponentType<Props>,
    subject: (p) => `You have a ticket for ${s(p, 'event_name', 'the event')}`,
  },
  refund_request_update: {
    component: RefundRequestUpdateEmail as ComponentType<Props>,
    subject: (p) =>
      p.approved
        ? `Your refund for ${s(p, 'event_name', 'the event')} is on its way`
        : `Update on your refund request for ${s(p, 'event_name', 'the event')}`,
  },
  order_refunded: {
    component: OrderRefundedEmail as ComponentType<Props>,
    subject: (p) => `Your refund for ${s(p, 'event_name', 'the event')}`,
  },
  event_invitation: {
    component: EventInvitationEmail as ComponentType<Props>,
    subject: (p) => `You're invited to ${s(p, 'event_name', 'an event')}`,
  },
  domain_access_request: {
    component: DomainAccessRequestEmail as ComponentType<Props>,
    subject: (p) =>
      `Access request: join Pana Space (${s(p, 'workspace_name', 'workspace')})`,
  },
  domain_access_declined: {
    component: DomainAccessDeclinedEmail as ComponentType<Props>,
    subject: (p) => `Access request update — ${s(p, 'workspace_name', 'workspace')}`,
  },
  ownership_transferred_new_owner: {
    component: OwnershipTransferredNewOwnerEmail as ComponentType<Props>,
    subject: (p) => `You're now the owner of ${s(p, 'workspace_name', 'your workspace')}`,
  },
  ownership_transferred_previous_owner: {
    component: OwnershipTransferredPreviousOwnerEmail as ComponentType<Props>,
    subject: (p) => `Ownership of ${s(p, 'workspace_name', 'your workspace')} transferred`,
  },
  workspace_deleted: {
    component: WorkspaceDeletedEmail as ComponentType<Props>,
    subject: (p) => `${s(p, 'workspace_name', 'Workspace')} has been deleted`,
  },
  workspace_deletion_scheduled_member: {
    component: WorkspaceDeletionScheduledMemberEmail as ComponentType<Props>,
    subject: (p) =>
      `${s(p, 'workspace_name', 'Workspace')} has been scheduled for deletion`,
  },
  workspace_deletion_scheduled_owner: {
    component: WorkspaceDeletionScheduledOwnerEmail as ComponentType<Props>,
    subject: (p) =>
      `Your workspace ${s(p, 'workspace_name', 'workspace')} is scheduled for deletion`,
  },
  connection_follow_up_custom: {
    component: ConnectionFollowUpCustomEmail as ComponentType<Props>,
    subject: (p) => s(p, 'subject', 'Nice to connect'),
  },
  form_organizer_notification: {
    component: FormOrganizerNotificationEmail as ComponentType<Props>,
    subject: (p) => `New submission: ${s(p, 'form_name', 'Form')}`,
  },
  form_auto_reply: {
    component: FormAutoReplyEmail as ComponentType<Props>,
    subject: (p) => `Thank you for submitting ${s(p, 'form_name', 'our form')}`,
  },
  insights_export: {
    component: InsightsExportEmail as ComponentType<Props>,
    subject: (p) => `Insights export · ${s(p, 'workspace_name', 'Workspace')}`,
  },
  lead_created: {
    component: LeadCreatedEmail as ComponentType<Props>,
    subject: (p) => `Thanks for connecting, ${s(p, 'lead_name', 'there')}`,
  },
  lead_created_internal: {
    component: LeadCreatedInternalEmail as ComponentType<Props>,
    subject: (p) =>
      `New lead captured: ${s(p, 'lead_name', 'Lead')} (${s(p, 'lead_company', 'Company')})`,
  },
  lead_assigned: {
    component: LeadAssignedEmail as ComponentType<Props>,
    subject: (p) => `Your inquiry has been received — ${s(p, 'company_name', 'our team')}`,
  },
  lead_status_change: {
    component: LeadStatusChangeEmail as ComponentType<Props>,
    subject: (p) => `An update on your inquiry with ${s(p, 'company_name', 'us')}`,
  },
  notification_alert: {
    component: NotificationAlertEmail as ComponentType<Props>,
    subject: (p) => s(p, 'title', 'New notification'),
  },
  lead_notification: {
    component: LeadNotificationEmail as ComponentType<Props>,
    subject: (p) => s(p, 'heading', 'Lead update'),
  },
  notification_daily_digest: {
    component: NotificationDailyDigestEmail as ComponentType<Props>,
    subject: (p) => `Daily digest · ${s(p, 'workspace_name', 'Workspace')}`,
  },
};

export const EMAIL_TEMPLATE_IDS = Object.keys(EMAIL_REGISTRY) as EmailTemplateId[];
