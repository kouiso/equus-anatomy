import type { ExpoConfig, ConfigContext } from 'expo/config';

// deliver.yml で target=stg を選ぶと APP_VARIANT=stg が立つ。
// package / bundle id と表示名が STG 用になり、同一端末で本番版と共存インストールできる。
// 未設定時は app.json の値をそのまま返す（本番・後方互換）。
// ID の正本は app.json。ここでは .stg を足すだけにして、同じ文字列を2か所に書かない。
const IS_STG = process.env.APP_VARIANT === 'stg';

export default ({ config }: ConfigContext): ExpoConfig => {
  // ConfigContext の config は Partial<ExpoConfig> だが、app.json が
  // name/slug 等の必須項目を全て持つので実体は ExpoConfig
  const base = config as ExpoConfig;
  if (!IS_STG) return base;
  return {
    ...base,
    name: `${base.name} (STG)`,
    ios: { ...base.ios, bundleIdentifier: `${base.ios?.bundleIdentifier}.stg` },
    android: { ...base.android, package: `${base.android?.package}.stg` },
  };
};
