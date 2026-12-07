import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HarrierCore, SyncPhase } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { SyncStatus } from './SyncStatus';

type Props = { children?: React.ReactNode } & Record<string, unknown>;

vi.mock('folds', () => {
  function Passthrough({ children, ...props }: Props) {
    return React.createElement('div', props, children);
  }

  return {
    Box: Passthrough,
    Text: Passthrough,
    Line: Passthrough,
    config: { space: { S100: '4px' } },
  };
});

vi.mock('../../styles/ContainerColor.css', () => ({
  ContainerColor: () => 'container-color',
}));

const makeCore = (phase: SyncPhase): HarrierCore =>
  ({
    auth: {
      sync: {
        getSnapshot: () => ({ revision: 1, value: { phase } }),
        subscribe: () => () => undefined,
      },
    },
  } as unknown as HarrierCore);

const render = (phase: SyncPhase): string =>
  renderToStaticMarkup(React.createElement(SyncStatus, { core: makeCore(phase) }));

describe('SyncStatus', () => {
  it('не показывает Connecting при первом рендере prepared', () => {
    expect(render('prepared')).not.toContain('Connecting');
  });

  it('показывает Connecting во время syncing', () => {
    expect(render('syncing')).toContain('Connecting');
  });

  it('показывает Connection Lost при error', () => {
    expect(render('error')).toContain('Connection Lost');
  });

  it('не показывает ничего при idle', () => {
    expect(render('idle')).toBe('');
  });
});
