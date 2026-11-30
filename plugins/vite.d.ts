// Types for `@blitzhash/shield/vite`. Works with `import blitzhashShield from '@blitzhash/shield/vite'`
// in vite.config.ts (ESM or CJS) and with `require('@blitzhash/shield/vite')`.
declare namespace blitzhashShield {
  interface ShieldViteOptions {
    /** Delete .map files and strip sourceMappingURL comments after the build. Default true. */
    stripMaps?: boolean;
    /** Print the read-only inspect report after the build. Default true. */
    inspect?: boolean;
    /** Obfuscate every .js file in the output folder in place. Default false (can break some apps; smoke test it). */
    obfuscate?: boolean;
    /** Plant anti-LLM decoy strings when obfuscating. Default true. */
    decoys?: boolean;
    /** Throw (fail the build) on high or critical inspect findings. Default false. */
    failOnFindings?: boolean;
    /** Override the output folder. Default: Vite `build.outDir`. */
    dir?: string;
  }
  interface ShieldVitePlugin {
    name: string;
    apply: 'build';
    configResolved(config: any): void;
    closeBundle(): void;
  }
  const blitzhashShield: (options?: ShieldViteOptions) => ShieldVitePlugin;
  export { blitzhashShield, blitzhashShield as default };
}
declare function blitzhashShield(options?: blitzhashShield.ShieldViteOptions): blitzhashShield.ShieldVitePlugin;
export = blitzhashShield;
