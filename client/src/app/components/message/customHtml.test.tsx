import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HarrierCore } from '@harrier/core';
import { describe, expect, it, vi } from 'vitest';
import { CoreProvider } from '../../hooks/useCore';
import { RenderMessageContent } from '../RenderMessageContent';

vi.hoisted(() => {
  (globalThis as { localStorage: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
});

const core = {} as HarrierCore;

describe('custom HTML', () => {
  it('renders formatted_body custom HTML', () => {
    const html = renderToStaticMarkup(
      <CoreProvider value={core}>
        <RenderMessageContent
          displayName="alice"
          msgType="m.text"
          ts={1}
          getContent={() =>
            ({
              msgtype: 'm.text',
              body: 'x',
              format: 'org.matrix.custom.html',
              formatted_body: '<b>x</b>',
            } as never)
          }
          htmlReactParserOptions={{}}
          linkifyOpts={{}}
        />
      </CoreProvider>
    );
    expect(html).toContain('<b>x</b>');
  });
});
