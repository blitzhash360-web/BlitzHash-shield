// Types for `@blitzhash/shield` (CommonJS).
export interface ShieldOptions {
  decoys?: boolean;
  seed?: number;
  obfuscator?: Record<string, unknown>;
  sourceFileName?: string;
  identifiers?: string[];
  strings?: string[];
}
export interface ShieldResult {
  code: string;
  decoysInjected: string[];
  bytesIn: number;
  bytesOut: number;
  sourceFileName: string | null;
}
export interface ShieldFileResult extends ShieldResult {
  inputPath: string;
  outputPath: string;
}
export interface ShieldPathOptions extends ShieldOptions {
  out?: string;
  dryRun?: boolean;
  inPlace?: boolean;
}
export interface InspectFinding {
  id: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  file: string;
  detail: string;
  advice: string;
}
export interface InspectReport {
  ok: boolean;
  target: string;
  filesScanned: number;
  findings: InspectFinding[];
  residual: string[];
}
export function shieldSource(source: string, options?: ShieldOptions): ShieldResult;
export function shieldFile(inputPath: string, options?: ShieldPathOptions): ShieldFileResult;
export function shieldPaths(input: string, options?: ShieldPathOptions): { files: ShieldFileResult[] };
export function collectFiles(input: string): string[];
export function defaultOutputPath(inputPath: string): string;
export function fixturePath(): string;
export function inspectPath(input: string): InspectReport;
export function stripSourceMaps(input: string, options?: { dryRun?: boolean; keepMaps?: boolean }): { strippedComments: string[]; deletedMaps: string[] };
export function stripSourceMapComments(source: string): string;
export function formatInspect(report: InspectReport, options?: { color?: boolean }): string;
export const IDENTIFIERS: readonly string[];
export const STRINGS: readonly string[];
export function defaultOptions(options?: { reservedNames?: string[]; seed?: number }): Record<string, unknown>;
