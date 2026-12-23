/**
 * Saves a file for the user. A browser downloads it. Android's in-app browser can't, so there the
 * phone's own "save to" screen asks where to put it (android/…/files/FilesPlugin.java).
 */
import { registerPlugin } from '@capacitor/core';
import { translate } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useUi } from '../state/ui';
import { isNativeApp } from './autofill';

interface FilesPlugin {
  /** Opens the phone's "save to" screen. `chosen` is false when the user goes back. */
  choose(o: { name: string; type: string }): Promise<{ chosen: boolean }>;
  /** Writes the file at the chosen place. */
  write(o: { content: string }): Promise<void>;
}

const Files = registerPlugin<FilesPlugin>('DarwishFiles');

/** False when the user went back without choosing a place, or the phone couldn't write there. */
export async function saveFile(name: string, content: string, type: string): Promise<boolean> {
  if (!isNativeApp()) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return true;
  }
  const say = (key: 'fileSaved' | 'fileNotSaved', tone: 'ok' | 'error') => useUi.getState().toast(translate(usePrefs.getState().lang, key), tone);
  try {
    // Two calls on purpose: Android keeps the details of the call that opens another screen, and
    // the content can be every password in plain text.
    if (!(await Files.choose({ name, type })).chosen) return false;
    await Files.write({ content });
    say('fileSaved', 'ok');
    return true;
  } catch {
    say('fileNotSaved', 'error');
    return false;
  }
}
