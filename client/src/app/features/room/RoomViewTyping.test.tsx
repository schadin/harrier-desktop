import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RoomViewTyping } from './RoomViewTyping';

vi.hoisted(() => {
  (globalThis as { localStorage: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
});

type Props = { children?: React.ReactNode } & Record<string, unknown>;

const state = vi.hoisted(() => ({
  members: [] as { userId: string; rawDisplayName?: string }[],
  typing: [] as { userId: string }[],
}));

vi.mock('folds', async (importOriginal) => {
  const actual = await importOriginal<typeof import('folds')>();
  function Passthrough({ children, ...props }: Props) {
    return React.createElement('div', props, children);
  }
  function Button({ children, ...props }: Props) {
    return React.createElement('button', { type: 'button', ...props }, children);
  }

  return {
    ...actual,
    as: <T,>(render: T) => render,
    Box: Passthrough,
    Text: Passthrough,
    Icon: Passthrough,
    IconButton: Button,
  };
});

vi.mock('jotai', () => ({
  useSetAtom: () => vi.fn(),
}));

vi.mock('../../state/typingMembers', () => ({
  roomIdToTypingMembersAtom: {},
}));

vi.mock('../../components/typing-indicator', () => ({
  TypingIndicator: () => React.createElement('span', { 'data-typing': 'true' }),
}));

vi.mock('../../hooks/useCoreSession', () => ({
  useCoreSession: () => ({ userId: '@me:example.org', deviceId: 'device', ready: true }),
}));

vi.mock('../../hooks/useRoomMembers', () => ({
  useRoomMembers: () => state.members,
}));

vi.mock('../../hooks/useRoomTypingMembers', () => ({
  useRoomTypingMember: () => state.typing,
}));

vi.mock('../../utils/matrix', () => ({
  getMxIdLocalPart: (userId: string) => userId.split(':')[0]?.replace('@', '') ?? userId,
}));

vi.mock('./RoomViewTyping.css', () => ({
  RoomViewTyping: 'room-view-typing',
  TypingText: 'typing-text',
}));

const render = (members: typeof state.members, typing: typeof state.typing) => {
  state.members = members;
  state.typing = typing;

  return renderToStaticMarkup(React.createElement(RoomViewTyping, { roomId: '!room:example.org' }));
};

describe('RoomViewTyping с несколькими участниками', () => {
  it('показывает двух участников', () => {
    const markup = render(
      [
        { userId: '@alice:example.org', rawDisplayName: 'Alice' },
        { userId: '@bob:example.org', rawDisplayName: 'Bob' },
      ],
      [{ userId: '@alice:example.org' }, { userId: '@bob:example.org' }]
    );

    expect(markup).toContain('Alice');
    expect(markup).toContain('Bob');
    expect(markup).toContain('are typing');
  });

  it('показывает трёх участников в обратном порядке', () => {
    const markup = render(
      [
        { userId: '@alice:example.org', rawDisplayName: 'Alice' },
        { userId: '@bob:example.org', rawDisplayName: 'Bob' },
        { userId: '@carol:example.org', rawDisplayName: 'Carol' },
      ],
      [
        { userId: '@alice:example.org' },
        { userId: '@bob:example.org' },
        { userId: '@carol:example.org' },
      ]
    );

    expect(markup).toContain('Carol');
    expect(markup).toContain('Bob');
    expect(markup).toContain('Alice');
    expect(markup.indexOf('Carol')).toBeLessThan(markup.indexOf('Bob'));
    expect(markup.indexOf('Bob')).toBeLessThan(markup.indexOf('Alice'));
  });

  it('показывает счётчик для более чем трёх участников', () => {
    const users = ['alice', 'bob', 'carol', 'dave', 'erin'].map((name) => ({
      userId: `@${name}:example.org`,
      rawDisplayName: name,
    }));
    const markup = render(
      users,
      users.map((user) => ({ userId: user.userId }))
    );

    expect(markup).toContain('2 others');
    expect(markup).toContain('are typing');
  });

  it('исключает текущего пользователя', () => {
    const markup = render(
      [
        { userId: '@me:example.org', rawDisplayName: 'Me' },
        { userId: '@alice:example.org', rawDisplayName: 'Alice' },
      ],
      [{ userId: '@me:example.org' }, { userId: '@alice:example.org' }]
    );

    expect(markup).not.toContain('Me');
    expect(markup).toContain('Alice');
    expect(markup).toContain('is typing');
  });

  it('не рисует индикатор без печатающих', () => {
    const markup = render([], []);

    expect(markup).toBe('');
  });
});
