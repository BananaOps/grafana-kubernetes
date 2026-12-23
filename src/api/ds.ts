import { lastValueFrom } from 'rxjs';
import { DataFrame, FieldType } from '@grafana/data';
import { getBackendSrv, toDataQueryResponse } from '@grafana/runtime';

/**
 * Thin helpers around Grafana's /api/ds/query endpoint. Going through Grafana
 * means we inherit the datasource auth, proxying and access control: the
 * plugin never talks to Prometheus or Loki directly.
 */

export interface InstantSample {
  labels: Record<string, string>;
  value: number;
}

export type InstantResult = Record<string, InstantSample[]>;

interface DsQuery {
  refId: string;
  datasource: { uid: string; type?: string };
  [key: string]: unknown;
}

async function dsQuery(
  queries: DsQuery[],
  from: string,
  to: string
): Promise<{ frames: DataFrame[]; errors: Record<string, string> }> {
  const response = await lastValueFrom(
    getBackendSrv().fetch<any>({
      url: '/api/ds/query',
      method: 'POST',
      data: { queries, from, to },
      showErrorAlert: false,
      // Grafana answers 207/400 with per-refId errors; we want to read them, not throw.
      responseType: 'json',
    })
  ).catch((err: any) => {
    // A 400/500 still carries per-query results; parse them when present.
    if (err?.data?.results) {
      return { data: err.data } as any;
    }
    throw new Error(err?.data?.message ?? err?.message ?? 'Datasource query failed');
  });

  const errors: Record<string, string> = {};
  const results = response.data?.results ?? {};
  for (const [refId, r] of Object.entries<any>(results)) {
    if (r?.error) {
      errors[refId] = r.error;
    }
  }
  const parsed = toDataQueryResponse(response);
  return { frames: parsed.data as DataFrame[], errors };
}

/**
 * Runs a batch of instant PromQL queries in a single HTTP call.
 * Queries that fail come back as an empty result and an entry in `errors`,
 * so a missing optional metric never breaks the whole view.
 */
export async function promInstant(
  uid: string,
  exprs: Record<string, string>
): Promise<{ data: InstantResult; errors: Record<string, string> }> {
  const queries: DsQuery[] = Object.entries(exprs).map(([refId, expr]) => ({
    refId,
    datasource: { uid, type: 'prometheus' },
    expr,
    instant: true,
    range: false,
    format: 'time_series',
    intervalMs: 60000,
    maxDataPoints: 1,
  }));
  const { frames, errors } = await dsQuery(queries, 'now-5m', 'now');

  const data: InstantResult = Object.fromEntries(Object.keys(exprs).map((k) => [k, [] as InstantSample[]]));
  for (const frame of frames) {
    const refId = frame.refId ?? '';
    const valueField = frame.fields.find((f) => f.type === FieldType.number);
    if (!valueField || !data[refId]) {
      continue;
    }
    const values = valueField.values as number[];
    const value = values[values.length - 1];
    if (value === undefined || value === null || Number.isNaN(value)) {
      continue;
    }
    data[refId].push({ labels: { ...(valueField.labels ?? {}) }, value });
  }
  return { data, errors };
}

export interface RangeOptions {
  from: number;
  to: number;
  stepMs: number;
}

/** Runs range PromQL queries and returns Grafana data frames (ready for PanelRenderer). */
export async function promRange(
  uid: string,
  exprs: Record<string, { expr: string; legend?: string }>,
  range: RangeOptions
) {
  const queries: DsQuery[] = Object.entries(exprs).map(([refId, q]) => ({
    refId,
    datasource: { uid, type: 'prometheus' },
    expr: q.expr,
    legendFormat: q.legend,
    range: true,
    instant: false,
    format: 'time_series',
    intervalMs: range.stepMs,
    interval: `${Math.max(1, Math.round(range.stepMs / 1000))}s`,
    maxDataPoints: Math.ceil((range.to - range.from) / range.stepMs),
  }));
  return dsQuery(queries, String(range.from), String(range.to));
}

/** Converts range query frames to plain series, grouped by refId. */
export function framesToSeries(
  frames: DataFrame[]
): Record<string, Array<{ labels: Record<string, string>; points: Array<[number, number]> }>> {
  const out: Record<string, Array<{ labels: Record<string, string>; points: Array<[number, number]> }>> = {};
  for (const frame of frames) {
    const time = frame.fields.find((f) => f.type === FieldType.time);
    if (!time) {
      continue;
    }
    for (const field of frame.fields) {
      if (field.type !== FieldType.number) {
        continue;
      }
      const points: Array<[number, number]> = [];
      for (let i = 0; i < frame.length; i++) {
        const v = field.values[i];
        if (v !== null && v !== undefined && !Number.isNaN(v)) {
          points.push([Number(time.values[i]), Number(v)]);
        }
      }
      (out[frame.refId ?? ''] ??= []).push({ labels: { ...(field.labels ?? {}) }, points });
    }
  }
  return out;
}

/** Runs a LogQL query and returns raw log frames. */
export async function lokiQuery(uid: string, expr: string, range: RangeOptions, maxLines = 500) {
  return dsQuery(
    [
      {
        refId: 'logs',
        datasource: { uid, type: 'loki' },
        expr,
        queryType: 'range',
        maxLines,
        direction: 'backward',
      },
    ],
    String(range.from),
    String(range.to)
  );
}

/** Extracts (time, line, labels) triples from Loki frames, in either the legacy or the dataplane format. */
export function framesToLogLines(frames: DataFrame[]) {
  const lines: Array<{ t: number; line: string; labels?: Record<string, string> }> = [];
  for (const frame of frames) {
    const time = frame.fields.find((f) => f.type === FieldType.time);
    const body =
      frame.fields.find((f) => f.name === 'Line' || f.name === 'body') ??
      frame.fields.find((f) => f.type === FieldType.string && !['id', 'tsNs', 'labels'].includes(f.name));
    const labelsField = frame.fields.find((f) => f.name === 'labels');
    if (!time || !body) {
      continue;
    }
    for (let i = 0; i < frame.length; i++) {
      const rawLabels = labelsField?.values[i];
      lines.push({
        t: Number(time.values[i]),
        line: String(body.values[i] ?? ''),
        labels: typeof rawLabels === 'string' ? safeJson(rawLabels) : rawLabels,
      });
    }
  }
  return lines.sort((a, b) => b.t - a.t);
}

function safeJson(s: string) {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}
