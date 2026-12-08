export type Kind = 'interval' | 'event' | 'per_unit';
export type Status = 'available' | 'overdue' | 'peak' | 'locked' | 'waiting' | 'maxed';

export interface Household {
  id: string;
  name: string;
  join_code: string;
  timezone: string;
  lock_fraction: number;
  cap: number;
  locked_at: string | null;
  lock_votes: string[];
  widget_key?: string;
}

export interface Member {
  user_id: string;
  household_id: string;
  display_name: string;
  color: string;
}

export interface Task {
  id: string;
  name: string;
  room: string;
  kind: Kind;
  base_points: number;
  peak_days: number | null;
  done_definition: string[];
  unit_label: string | null;
  max_units: number | null;
  requires_task_id: string | null;
  sort: number;
}

export interface BoardTask extends Task {
  points: number;
  factor: number;
  status: Status;
  last_done_at: string | null;
  last_user: string | null;
  unlock_at: string | null;
}

export interface Completion {
  id: string;
  task_id: string;
  user_id: string;
  partner_id: string | null;
  done_at: string;
  quantity: number;
  points: number;
  task_name: string;
  unit_label: string | null;
}

export type ProposalKind = 'update_task' | 'add_task' | 'remove_task' | 'update_rules';

export interface Proposal {
  id: string;
  proposed_by: string;
  kind: ProposalKind;
  task_id: string | null;
  task_name: string | null;
  payload: Record<string, unknown>;
  reason: string | null;
  status: 'open' | 'accepted' | 'rejected' | 'withdrawn' | 'applied';
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface Standing {
  month: string; // YYYY-MM-01
  user_id: string;
  points: number;
  tasks: number;
}

export interface Snapshot {
  household: Household;
  members: Member[];
  board: BoardTask[];
  feed: Completion[];
  standings: Standing[];
  proposals: Proposal[];
}

export interface Api {
  readonly demo: boolean;
  userId(): string | null;
  onAuthChange(cb: () => void): void;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  hasHousehold(): Promise<boolean>;
  createHousehold(displayName: string, lockAt: string): Promise<void>;
  joinHousehold(code: string, displayName: string): Promise<void>;
  load(): Promise<Snapshot>;
  complete(taskId: string, quantity: number, together: boolean): Promise<Completion>;
  undo(completionId: string): Promise<void>;
  propose(kind: ProposalKind, taskId: string | null, payload: Record<string, unknown>, reason?: string): Promise<Proposal>;
  decide(proposalId: string, accept: boolean): Promise<void>;
  withdraw(proposalId: string): Promise<void>;
  voteLock(): Promise<void>;
  subscribe(cb: () => void): () => void;
  push: PushApi;
  rotateWidgetKey(): Promise<void>;
  widgetBase(): string | null;
  switchUser?(): void; // alleen demo
}

export interface PushApi {
  state(): Promise<'unsupported' | 'needs-install' | 'denied' | 'off' | 'on'>;
  enable(): Promise<void>;
}
