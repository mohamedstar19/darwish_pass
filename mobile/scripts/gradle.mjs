// Runs the Android Gradle build with Android Studio's JDK and SDK, so no global setup is needed.
//   node scripts/gradle.mjs assembleDebug
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const androidDir = path.join(here, '..', 'android');
const win = process.platform === 'win32';

const jdkCandidates = [
  process.env.DPM_JAVA_HOME,
  win ? 'C:\\Program Files\\Android\\Android Studio\\jbr' : '/opt/android-studio/jbr',
  '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
  process.env.JAVA_HOME,
].filter(Boolean);
const javaHome = jdkCandidates.find((p) => existsSync(path.join(p, 'bin', win ? 'java.exe' : 'java')));

const sdk =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  (win ? path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk') : path.join(os.homedir(), 'Android', 'Sdk'));
const localProps = path.join(androidDir, 'local.properties');
if (!existsSync(localProps)) writeFileSync(localProps, `sdk.dir=${sdk.replaceAll('\\', '\\\\').replaceAll(':', '\\:')}\n`);

const env = { ...process.env, ANDROID_HOME: sdk, ...(javaHome ? { JAVA_HOME: javaHome } : {}) };
const tasks = process.argv.slice(2);
// Full path: some shells don't look in the current folder for programs.
const wrapper = path.join(androidDir, win ? 'gradlew.bat' : 'gradlew');
const r = spawnSync(win ? `"${wrapper}"` : wrapper, [...(tasks.length ? tasks : ['assembleDebug']), '--console=plain'], {
  cwd: androidDir,
  env,
  stdio: 'inherit',
  shell: win,
});
process.exit(r.status ?? 1);
