export interface VercelRequestLike {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[] | undefined>;
  body?: Record<string, unknown>;
}

export interface VercelResponseLike {
  status: (statusCode: number) => VercelResponseLike;
  json: (body: unknown) => void;
  send?: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
}
