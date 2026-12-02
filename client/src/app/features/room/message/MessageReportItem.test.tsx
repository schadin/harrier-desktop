import React, { type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import type { HarrierCore } from '@harrier/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AsyncStatus } from '../../../hooks/useAsyncCallback';
import { CoreProvider } from '../../../hooks/useCore';
import { MessageReportItem } from './Message';

type CapturedProps = Record<string, unknown>;
type AsyncCallback = (...args: unknown[]) => Promise<unknown>;

const noop = () => undefined;

const ui = vi.hoisted(() => ({
  renderedTexts: [] as unknown[],
  buttons: [] as CapturedProps[],
  iconButtons: [] as CapturedProps[],
  inputs: [] as CapturedProps[],
  forms: [] as CapturedProps[],
  overlays: [] as CapturedProps[],
  dialogs: [] as CapturedProps[],
  focusTraps: [] as CapturedProps[],
  asyncCallbacks: [] as AsyncCallback[],
  forcedReportState: null as null | { status: string; data?: unknown; error?: unknown },
  reportMessage: vi.fn(),
}));

vi.mock('folds', async (importOriginal) => {
  const actual = await importOriginal<typeof import('folds')>();

  const passthrough = ({ children }: { children?: ReactNode }) => children ?? null;
  const capture =
    (sink: CapturedProps[], render?: (props: CapturedProps) => ReactNode) =>
    (props: CapturedProps) => {
      sink.push(props);
      return render ? render(props) : null;
    };

  return {
    ...actual,
    as: (render: (props: CapturedProps, ref: unknown) => ReactNode) => render,
    Overlay: capture(ui.overlays, (props) => (props.open ? (props.children as ReactNode) : null)),
    OverlayBackdrop: () => null,
    OverlayCenter: passthrough,
    FocusTrap: capture(ui.focusTraps, passthrough),
    Dialog: capture(ui.dialogs, passthrough),
    Header: passthrough,
    Box: (props: CapturedProps) => {
      if (props.as === 'form') ui.forms.push(props);
      return (props.children as ReactNode) ?? null;
    },
    Text: (props: CapturedProps) => {
      ui.renderedTexts.push(props.children);
      return null;
    },
    IconButton: capture(ui.iconButtons),
    Icon: () => null,
    Input: capture(ui.inputs),
    Button: capture(ui.buttons, passthrough),
    Spinner: () => null,
  };
});

vi.mock('focus-trap-react', () => ({
  default: (props: CapturedProps) => {
    ui.focusTraps.push(props);
    return (props.children as ReactNode) ?? null;
  },
}));

vi.mock('../../../hooks/useAsyncCallback', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../hooks/useAsyncCallback')>();
  return {
    ...actual,
    useAsyncCallback: (asyncCallback: AsyncCallback) => {
      ui.asyncCallbacks.push(asyncCallback);
      return [ui.forcedReportState ?? { status: AsyncStatus.Idle }, ui.reportMessage];
    },
  };
});

vi.hoisted(() => {
  const hoistedNoop = () => undefined;
  const EmptyClass = class {};
  const documentStub = {
    nodeType: 9,
    body: {
      nodeType: 1,
      addEventListener: hoistedNoop,
      removeEventListener: hoistedNoop,
      appendChild: hoistedNoop,
    },
    head: { appendChild: hoistedNoop },
    documentElement: {},
    activeElement: null,
    defaultView: null as unknown,
    createElement: () => ({
      style: {},
      setAttribute: hoistedNoop,
      removeAttribute: hoistedNoop,
      appendChild: hoistedNoop,
      insertBefore: hoistedNoop,
      removeChild: hoistedNoop,
      addEventListener: hoistedNoop,
      removeEventListener: hoistedNoop,
    }),
    createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text }),
    addEventListener: hoistedNoop,
    removeEventListener: hoistedNoop,
  };
  const windowStub = {
    navigator: { platform: 'Linux', userAgent: 'node' },
    HTMLElement: EmptyClass,
    HTMLIFrameElement: EmptyClass,
    innerWidth: 1024,
    innerHeight: 768,
    addEventListener: hoistedNoop,
    removeEventListener: hoistedNoop,
    getSelection: () => null,
    matchMedia: () => ({
      matches: false,
      addEventListener: hoistedNoop,
      removeEventListener: hoistedNoop,
    }),
    document: documentStub,
  };
  documentStub.defaultView = windowStub;
  (globalThis as { document: unknown }).document = documentStub;
  (globalThis as { window: unknown }).window = windowStub;
  vi.stubGlobal('navigator', windowStub.navigator);
  (globalThis as { localStorage: unknown }).localStorage = {
    getItem: () => null,
    setItem: hoistedNoop,
    removeItem: hoistedNoop,
  };
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const reportEvent = vi.fn(() => Promise.resolve({ ok: true, value: undefined }));
const core = { rooms: { reportEvent } } as unknown as HarrierCore;

const resetUi = () => {
  ui.renderedTexts.length = 0;
  ui.buttons.length = 0;
  ui.iconButtons.length = 0;
  ui.inputs.length = 0;
  ui.forms.length = 0;
  ui.overlays.length = 0;
  ui.dialogs.length = 0;
  ui.focusTraps.length = 0;
  ui.asyncCallbacks.length = 0;
  ui.forcedReportState = null;
  ui.reportMessage.mockReset();
  ui.reportMessage.mockImplementation(async (...args: unknown[]) => {
    const callback = ui.asyncCallbacks[ui.asyncCallbacks.length - 1];
    await callback?.(...args);
  });
  reportEvent.mockReset();
  reportEvent.mockImplementation(() => Promise.resolve({ ok: true, value: undefined }));
};

const createContainer = (): Element => {
  const ownerDocument = (globalThis as unknown as { document: Record<string, unknown> }).document;
  const container: Record<string, unknown> = {
    nodeType: 1,
    nodeName: 'DIV',
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument,
    parentNode: null,
    childNodes: [],
    firstChild: null,
    lastChild: null,
    nextSibling: null,
    previousSibling: null,
    addEventListener: noop,
    removeEventListener: noop,
    appendChild: (child: unknown) => child,
    insertBefore: (child: unknown) => child,
    removeChild: (child: unknown) => child,
    setAttribute: noop,
    removeAttribute: noop,
    style: {},
  };
  return container as unknown as Element;
};

const renderReport = async (onClose = vi.fn()) => {
  const root = createRoot(createContainer());
  await act(async () => {
    root.render(
      <CoreProvider value={core}>
        <MessageReportItem roomId="!room" eventId="$event" onClose={onClose} />
      </CoreProvider>
    );
  });
  return { root, onClose };
};

const unmount = async (root: Root) => {
  await act(async () => {
    root.unmount();
  });
};

const openReport = async () => {
  const trigger = ui.buttons.find((button) => button.type !== 'submit');
  await act(async () => {
    (trigger?.onClick as ((event?: unknown) => void) | undefined)?.({});
  });
};

const submitReport = async (value: string) => {
  const reasonInput = { value };
  const preventDefault = vi.fn();
  const event = { preventDefault, target: { reasonInput } };
  await act(async () => {
    const onSubmit = ui.forms[ui.forms.length - 1]?.onSubmit as
      | ((event: unknown) => void)
      | undefined;
    onSubmit?.(event);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  return { reasonInput, preventDefault };
};

beforeEach(resetUi);

describe('MessageReportItem render', () => {
  it('renders Report trigger', async () => {
    const { root } = await renderReport();
    try {
      expect(ui.renderedTexts).toContain('Report');
    } finally {
      await unmount(root);
    }
  });

  it('submits empty reason with score -50 and default text', async () => {
    const { root } = await renderReport();
    try {
      await openReport();
      const { reasonInput } = await submitReport('   ');

      expect(ui.reportMessage).toHaveBeenCalledWith('$event', -50, 'No reason provided');
      expect(reportEvent).toHaveBeenCalledWith('!room', '$event', -50, 'No reason provided');
      expect(reasonInput.value).toBe('');
    } finally {
      await unmount(root);
    }
  });

  it('submits trimmed non-empty reason with score -100 and clears input', async () => {
    const { root } = await renderReport();
    try {
      await openReport();
      const { reasonInput } = await submitReport('  report reason  ');

      expect(ui.reportMessage).toHaveBeenCalledWith('$event', -100, 'report reason');
      expect(reportEvent).toHaveBeenCalledWith('!room', '$event', -100, 'report reason');
      expect(reasonInput.value).toBe('');
    } finally {
      await unmount(root);
    }
  });

  it('requires reason and opens report form', async () => {
    const { root } = await renderReport();
    try {
      expect(ui.overlays[ui.overlays.length - 1]?.open).toBe(false);
      await openReport();

      expect(ui.overlays[ui.overlays.length - 1]?.open).toBe(true);
      expect(ui.dialogs.length).toBeGreaterThan(0);
      expect(ui.renderedTexts).toContain('Report Message');
      expect(
        ui.inputs.some((input) => input.name === 'reasonInput' && input.required === true)
      ).toBe(true);
    } finally {
      await unmount(root);
    }
  });

  it('renders error status text', async () => {
    ui.forcedReportState = { status: AsyncStatus.Error, error: new Error('failed') };
    const { root } = await renderReport();
    try {
      await openReport();
      expect(ui.renderedTexts).toContain('Failed to report message! Please try again.');
    } finally {
      await unmount(root);
    }
  });

  it('renders success status text', async () => {
    ui.forcedReportState = { status: AsyncStatus.Success, data: undefined };
    const { root } = await renderReport();
    try {
      await openReport();
      expect(ui.renderedTexts).toContain('Message has been reported to server.');
    } finally {
      await unmount(root);
    }
  });

  it('opens and closes dialog and calls onClose', async () => {
    const onClose = vi.fn();
    const { root } = await renderReport(onClose);
    try {
      expect(ui.overlays[ui.overlays.length - 1]?.open).toBe(false);
      await openReport();
      expect(ui.overlays[ui.overlays.length - 1]?.open).toBe(true);
      expect(onClose).not.toHaveBeenCalled();

      const close = ui.iconButtons[ui.iconButtons.length - 1];
      await act(async () => {
        (close?.onClick as ((event?: unknown) => void) | undefined)?.({});
      });

      expect(ui.overlays[ui.overlays.length - 1]?.open).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      await unmount(root);
    }
  });

  it('blocks resubmit while loading or success', async () => {
    const checkBlocked = async (status: AsyncStatus) => {
      resetUi();
      ui.forcedReportState = { status };
      const { root } = await renderReport();
      try {
        await openReport();
        const { reasonInput } = await submitReport('reason');

        expect(ui.reportMessage).not.toHaveBeenCalled();
        expect(reportEvent).not.toHaveBeenCalled();
        expect(reasonInput.value).toBe('reason');
        expect(
          ui.buttons.some((button) => button.type === 'submit' && button['aria-disabled'] === true)
        ).toBe(true);
      } finally {
        await unmount(root);
      }
    };

    await checkBlocked(AsyncStatus.Loading);
    await checkBlocked(AsyncStatus.Success);
  });
});
