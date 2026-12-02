import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CoreCapabilities } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { MessageDeleteItem, MessageQuickReactions } from './Message';
import { MessageEditor } from './MessageEditor';

vi.hoisted(() => {
  (globalThis as { localStorage: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
});

const state = vi.hoisted(() => ({
  capabilities: {
    calls: false,
    threads: false,
    crypto: false,
    readOnly: false,
  } as CoreCapabilities,
}));

type Props = { children?: React.ReactNode } & Record<string, unknown>;

vi.mock('folds', async (importOriginal) => {
  const actual = await importOriginal<typeof import('folds')>();
  function Passthrough({ children, ...props }: Props) {
    return React.createElement('div', props, children);
  }
  function Button({ children, disabled, ...props }: Props) {
    return React.createElement('button', { type: 'button', ...props, disabled }, children);
  }

  return {
    ...actual,
    as: (render: (props: Props, ref: unknown) => React.ReactNode) => render,
    Box: Passthrough,
    Text: Passthrough,
    MenuItem: Passthrough,
    Icon: Passthrough,
    IconButton: Passthrough,
    Button,
    Chip: Button,
    Input: Passthrough,
    Spinner: Passthrough,
    Overlay: Passthrough,
    OverlayBackdrop: Passthrough,
    OverlayCenter: Passthrough,
    Dialog: Passthrough,
    DialogHeader: Passthrough,
    Header: Passthrough,
    Modal: Passthrough,
    Line: Passthrough,
  };
});

vi.mock('focus-trap-react', () => ({
  default: ({ children }: Props) => React.createElement(React.Fragment, null, children),
}));

vi.mock('../../../hooks/useCore', () => ({
  useCore: () => ({ capabilities: state.capabilities }),
}));

vi.mock('../../../hooks/useCoreSession', () => ({
  useCoreSession: () => ({ userId: '@me:example.org', deviceId: 'device', ready: true }),
}));

vi.mock('../../../hooks/useRecentEmoji', () => ({
  useRecentEmoji: () => [{ unicode: '👍', shortcode: 'thumbsup' }],
}));

vi.mock('../../../hooks/useAsyncCallback', () => ({
  AsyncStatus: { Idle: 'idle', Loading: 'loading', Success: 'success', Error: 'error' },
  useAsyncCallback: () => [{ status: 'idle' }, vi.fn()],
}));

vi.mock('../../../utils/send', () => ({
  notifySendError: vi.fn(),
}));

vi.mock('../../../components/editor', () => ({
  AUTOCOMPLETE_PREFIXES: [],
  AutocompletePrefix: {
    RoomMention: 'room',
    UserMention: 'user',
    Emoticon: 'emoticon',
    Command: 'command',
  },
  CustomEditor: ({ placeholder, bottom }: { placeholder?: string; bottom?: React.ReactNode }) =>
    React.createElement('div', null, placeholder, bottom),
  EmoticonAutocomplete: () => null,
  RoomMentionAutocomplete: () => null,
  UserMentionAutocomplete: () => null,
  Toolbar: () => null,
  createEmoticonElement: vi.fn(),
  customHtmlEqualsPlainText: () => true,
  getAutocompleteQuery: () => undefined,
  getPrevWordRange: () => undefined,
  getMentions: () => ({ users: new Set<string>(), room: false }),
  htmlToEditorInput: () => [],
  moveCursor: vi.fn(),
  plainToEditorInput: () => [],
  toMatrixCustomHTML: () => '',
  toPlainText: () => '',
  trimCustomHtml: () => '',
  useEditor: () => ({ children: [] }),
}));

vi.mock('./styles.css', () => ({
  MessageMenuItemText: 'message-menu-item',
  MessageQuickReaction: 'message-quick-reaction',
}));

const render = (readOnly: boolean, node: React.ReactElement) => {
  state.capabilities = { calls: false, threads: false, crypto: false, readOnly };
  return renderToStaticMarkup(node);
};

describe('read-only message actions', () => {
  it('does not offer redaction when readOnly is true', () => {
    expect(
      render(true, React.createElement(MessageDeleteItem, { roomId: '!room', eventId: '$event' }))
    ).not.toContain('Delete Message');
    expect(
      render(false, React.createElement(MessageDeleteItem, { roomId: '!room', eventId: '$event' }))
    ).toContain('Delete Message');
  });

  it('does not offer quick reactions when readOnly is true', () => {
    expect(
      render(true, React.createElement(MessageQuickReactions, { onReaction: vi.fn() }))
    ).not.toContain('thumbsup');
    expect(
      render(false, React.createElement(MessageQuickReactions, { onReaction: vi.fn() }))
    ).toContain('thumbsup');
  });

  it('does not offer the message editor when readOnly is true', () => {
    const content = { msgtype: 'm.text', body: 'hello', raw: {} };

    expect(
      render(
        true,
        React.createElement(MessageEditor, {
          roomId: '!room',
          eventId: '$event',
          content,
          onCancel: vi.fn(),
        })
      )
    ).not.toContain('Save');
    expect(
      render(
        false,
        React.createElement(MessageEditor, {
          roomId: '!room',
          eventId: '$event',
          content,
          onCancel: vi.fn(),
        })
      )
    ).toContain('Save');
  });
});
