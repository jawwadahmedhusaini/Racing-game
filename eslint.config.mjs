import parser from '@babel/eslint-parser';

export default [
  {ignores:['dist/**','dist-pages/**','dist-benchmark/**','artifacts/**','node_modules/**']},
  {
    files:['src/**/*.ts','tests/**/*.ts','scripts/perf/**/*.ts','*.ts'],
    languageOptions:{
      parser,
      parserOptions:{requireConfigFile:false,babelOptions:{parserOpts:{plugins:['typescript']}}},
    },
  },
  {
    files:['**/*.{mjs,ts}'],
    rules:{
      'no-constant-binary-expression':'error',
      'no-debugger':'error',
      'no-dupe-args':'error',
      'no-dupe-keys':'error',
      'no-duplicate-case':'error',
      'no-sparse-arrays':'error',
      'no-unreachable':'error',
      'no-unsafe-finally':'error',
    },
  },
];
