export type ActNumber = 1 | 2 | 3;

export type StoryRoute = 'rooftop' | 'underground';

export type Act1ChoiceId = 'rooftop' | 'underground';
export type Act2ChoiceId = 'laser' | 'shield' | 'swarm';
export type Act3ChoiceId = 'flare' | 'breach';
export type ChoiceId = Act1ChoiceId | Act2ChoiceId | Act3ChoiceId;

export type ChoiceTone = 'route' | 'help' | 'sabotage' | 'finale';

export type EndingId = 'helicopter-rescue' | 'breakout-survival' | 'overrun';

export type GamePhase =
  | 'ready'
  | 'act-1-wave'
  | 'decision-1'
  | 'act-2-wave'
  | 'decision-2'
  | 'act-2-action'
  | 'act-3-boss'
  | 'decision-3'
  | 'ending';

export type WindowResolutionKind =
  | 'majority'
  | 'tie-auto'
  | 'zero-vote-auto';

export interface DecisionOptionSummary {
  readonly id: ChoiceId;
  readonly labelTh: string;
  readonly icon: ChoiceId;
  readonly tone: ChoiceTone;
}

export interface DecisionWindowSnapshot {
  readonly windowId: string;
  readonly act: ActNumber;
  readonly titleTh: string;
  readonly options: readonly DecisionOptionSummary[];
  readonly durationMs: number;
  readonly remainingMs: number;
  readonly counts: Readonly<Record<string, number>>;
  readonly totalVotes: number;
}

export interface ResolvedWindowSummary {
  readonly windowId: string;
  readonly winnerId: ChoiceId;
  readonly winnerLabelTh: string;
  readonly resolution: WindowResolutionKind;
  readonly totalVotes: number;
}

export interface RoomStateSnapshot {
  readonly roomCode: string;
  readonly roundNumber: number;
  readonly phase: GamePhase;
  readonly act: ActNumber;
  readonly route: StoryRoute | null;
  readonly act2Action: Act2ChoiceId | null;
  readonly act3Choice: Act3ChoiceId | null;
  readonly ending: EndingId | null;
  readonly survivorHp: number;
  readonly maxHp: number;
  readonly bossHp: number | null;
  readonly bossMaxHp: number | null;
  readonly activeWindow: DecisionWindowSnapshot | null;
  readonly lastResolvedWindow: ResolvedWindowSummary | null;
  readonly connectedVoterCount: number;
  readonly updatedAtMs: number;
}

export interface VoteSubmission {
  readonly voterId: string;
  readonly windowId: string;
  readonly choiceId: ChoiceId;
  readonly sentAtMs: number;
}

export interface VoterJoinEvent {
  readonly voterId: string;
  readonly joinedAtMs: number;
}
