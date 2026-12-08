export interface NewsProxyResult {
  status: number;
  body: unknown;
}

export function getNewsFromProvider(query: string): Promise<NewsProxyResult>;
