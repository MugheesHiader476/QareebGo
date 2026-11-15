import baseConfig from '@qareebgo/config/eslint/base';

const config = [...baseConfig, { ignores: ['.expo/**', '.expo-export-check/**', 'expo-env.d.ts'] }];

export default config;
