export interface NewsProxyResult {
  status: number;
  body: unknown;
}

export function getNewsFromProvider(
  query: string,
  language?: 'hi' | 'en',
  offset?: number,
  fresh?: boolean,
): Promise<NewsProxyResult>;
