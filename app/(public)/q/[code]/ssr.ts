import React from 'react';
import { renderToString } from 'react-dom/server';
import { PublicCodeSchema } from '../../../../lib/contracts/common';
import type { PublicTokenStatusFound } from '../../../../lib/contracts/public';
import PublicTokenPage from './page';

export interface RenderPublicSsrOptions {
  code: string;
  templateHtml: string;
  getStatus?: (rawCode: string) => Promise<PublicTokenStatusFound | null>;
}

/**
 * Server-renders `/q/[code]` from the provided `getStatus(code)` loader (`BE-4`),
 * injects `<meta name="robots" content="noindex, nofollow" />`, and embeds only
 * the public projection payload inside `<script type="application/json">`.
 */
export async function renderPublicTokenSsrHtml({
  code,
  templateHtml,
  getStatus,
}: RenderPublicSsrOptions): Promise<string> {
  let initialData: PublicTokenStatusFound | null = null;
  let initialNotFound = false;

  const isMock =
    process.env.NODE_ENV !== 'production' &&
    (process.env.NEXT_PUBLIC_API_MOCK === 'true' ||
      process.env.VITE_API_MOCK === 'true');

  if (!isMock) {
    const codeValid = PublicCodeSchema.safeParse(code).success;
    if (!codeValid) {
      initialNotFound = true;
    } else if (getStatus) {
      try {
        const projection = await getStatus(code);
        if (projection) {
          initialData = projection;
          initialNotFound = false;
        } else {
          initialNotFound = true;
        }
      } catch {
        initialData = null;
        initialNotFound = false;
      }
    }
  }

  const ssrMarkup = renderToString(
    React.createElement(PublicTokenPage, {
      params: { code },
      initialData,
      initialNotFound,
    }),
  );

  const safePayload = JSON.stringify({
    code,
    initialData,
    initialNotFound,
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  const withNoIndex = templateHtml.includes('name="robots"')
    ? templateHtml
    : templateHtml.replace(
        '</head>',
        () => '    <meta name="robots" content="noindex, nofollow" />\n  </head>',
      );

  return withNoIndex.replace(
    '<div id="root"></div>',
    () =>
      `<div id="root">${ssrMarkup}</div><script type="application/json" id="__qp-public-data">${safePayload}</script>`,
  );
}
