/** Where an application stands after the user applied. Exactly one at a time (or none = just applied). */
export const APP_STAGES = ['invited', 'in-progress', 'failed', 'rejected'] as const;
export type AppStage = (typeof APP_STAGES)[number];
export const STAGE_LABEL: Record<AppStage, string> = { invited: 'Invited', 'in-progress': 'In progress', failed: 'Failed', rejected: 'Rejected' };
export const STAGE_ICON: Record<AppStage, string> = { invited: '✉', 'in-progress': '⏳', failed: '✗', rejected: '✗' };
