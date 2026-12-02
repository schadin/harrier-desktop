import type { UIAChallengeView, UIAFlowView, UIAAuthDict } from '@harrier/core';

export type UIAFlow = UIAFlowView;
export type AuthData = UIAChallengeView;
export type AuthDict = UIAAuthDict;
export type UIAParams = Readonly<Record<string, Readonly<Record<string, unknown>>>>;
