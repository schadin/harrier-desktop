import { describe, expect, it } from 'vitest';
import type { UIAChallengeView, UIAFlowView } from '@harrier/core';
import {
  getSupportedUIAFlows,
  getUIACompleted,
  getUIAFlowForStages,
  getUIAParams,
  getUIASession,
} from './matrix-uia';

const flows: readonly UIAFlowView[] = Object.freeze([
  Object.freeze({ stages: Object.freeze(['m.login.sso']) }),
  Object.freeze({ stages: Object.freeze(['m.login.dummy', 'm.login.password']) }),
]);

describe('readonly UIA views', () => {
  it('selects password before SSO without mutating frozen flows', () => {
    expect(getUIAFlowForStages(flows, ['m.login.password'])).toBe(flows[1]);
    expect(getUIAFlowForStages(flows, ['m.login.sso'])).toBe(flows[0]);
    expect(getSupportedUIAFlows(flows, Object.freeze(['m.login.password', 'm.login.sso']))).toEqual(
      [flows[0]]
    );
    expect(flows.map((flow) => [...flow.stages])).toEqual([
      ['m.login.sso'],
      ['m.login.dummy', 'm.login.password'],
    ]);
  });

  it('preserves special session strings and readonly completed/params data', () => {
    const session = 'uia session+/=&?';
    const completed = Object.freeze(['m.login.dummy']);
    const params = Object.freeze({
      'm.login.password': Object.freeze({ type: 'm.id.user' }),
    });
    const authData: UIAChallengeView = Object.freeze({
      session,
      completed,
      params,
      flows,
    });

    expect(getUIASession(authData)).toBe(session);
    expect(getUIACompleted(authData)).toBe(completed);
    expect(getUIAParams(authData)).toBe(params);
  });
});
