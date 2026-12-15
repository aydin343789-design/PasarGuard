import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  bytesToUtf8,
  randomBytes,
  utf8ToBytes,
} from './encoding';
import type { GerehAppState } from './types';

const VAULT_DATA_KEY = 'gereh_vault_blob_v1';
const DEVICE_KEY_SLOT = 'gereh_keystore_sym_v1';
const ISOLATED_FLAG_KEY = 'gereh_isolated_device_v1';
const AAD = utf8ToBytes('gereh-sqlcipher-web-vault-v1');

interface StoredVaultBlob {
  v: 1;
  protectedByPasscode: boolean;
  salt: string; // base64url 16 bytes
  nonce: string; // base64url 12 bytes
  ct: string; // base64url ChaCha20-Poly1305 ciphertext
  updatedAt: number;
}

export function isIsolatedDeviceTab(): boolean {
  try {
    return sessionStorage.getItem(ISOLATED_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function enableIsolatedDeviceTab(): void {
  sessionStorage.setItem(ISOLATED_FLAG_KEY, '1');
}

function getStore(): Storage {
  return isIsolatedDeviceTab() ? sessionStorage : localStorage;
}

function getOrCreateDeviceKey(): Uint8Array {
  const store = getStore();
  const existing = store.getItem(DEVICE_KEY_SLOT);
  if (existing) {
    const parsed = base64UrlToBytes(existing);
    if (parsed.length === 32) return parsed;
  }
  const fresh = randomBytes(32);
  store.setItem(DEVICE_KEY_SLOT, bytesToBase64Url(fresh));
  return fresh;
}

function derivePasscodeKey(passcode: string, salt: Uint8Array): Uint8Array {
  return pbkdf2(sha256, utf8ToBytes(passcode), salt, { c: 60_000, dkLen: 32 });
}

export function inspectVaultStatus(): {
  exists: boolean;
  locked: boolean;
  sizeBytes: number;
  updatedAt?: number;
} {
  try {
    const raw = getStore().getItem(VAULT_DATA_KEY);
    if (!raw) return { exists: false, locked: false, sizeBytes: 0 };
    const blob = JSON.parse(raw) as StoredVaultBlob;
    return {
      exists: true,
      locked: Boolean(blob.protectedByPasscode),
      sizeBytes: utf8ToBytes(raw).length,
      updatedAt: blob.updatedAt,
    };
  } catch {
    return { exists: false, locked: false, sizeBytes: 0 };
  }
}

export function saveVault(state: GerehAppState, passcode?: string): number {
  const store = getStore();
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const usePasscode = Boolean(passcode && passcode.length > 0 && state.passcodeEnabled);
  const key = usePasscode ? derivePasscodeKey(passcode!, salt) : getOrCreateDeviceKey();

  const serialized = utf8ToBytes(JSON.stringify(state));
  const ct = chacha20poly1305(key, nonce, AAD).encrypt(serialized);
  const blob: StoredVaultBlob = {
    v: 1,
    protectedByPasscode: usePasscode,
    salt: bytesToBase64Url(salt),
    nonce: bytesToBase64Url(nonce),
    ct: bytesToBase64Url(ct),
    updatedAt: Date.now(),
  };

  if (usePasscode) {
    // Do not leave unwrapped device master key around when locked by passcode
    store.removeItem(DEVICE_KEY_SLOT);
  }

  const encoded = JSON.stringify(blob);
  store.setItem(VAULT_DATA_KEY, encoded);
  return utf8ToBytes(encoded).length;
}

export function loadVault(passcode?: string): GerehAppState | null {
  try {
    const raw = getStore().getItem(VAULT_DATA_KEY);
    if (!raw) return null;
    const blob = JSON.parse(raw) as StoredVaultBlob;
    const salt = base64UrlToBytes(blob.salt);
    const nonce = base64UrlToBytes(blob.nonce);
    const ct = base64UrlToBytes(blob.ct);
    const key = blob.protectedByPasscode
      ? derivePasscodeKey(passcode || '', salt)
      : getOrCreateDeviceKey();
    const plain = chacha20poly1305(key, nonce, AAD).decrypt(ct);
    return JSON.parse(bytesToUtf8(plain)) as GerehAppState;
  } catch {
    return null;
  }
}

export function getVaultCiphertextPreview(): string {
  const raw = getStore().getItem(VAULT_DATA_KEY);
  if (!raw) return '';
  try {
    const blob = JSON.parse(raw) as StoredVaultBlob;
    return blob.ct.slice(0, 96) + (blob.ct.length > 96 ? '…' : '');
  } catch {
    return raw.slice(0, 96);
  }
}

export function wipeVaultCompletely(): void {
  const store = getStore();
  store.removeItem(VAULT_DATA_KEY);
  store.removeItem(DEVICE_KEY_SLOT);
}

interface BackupBlob {
  app: 'gereh';
  v: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  nonce: string;
  ct: string;
  createdAt: number;
}

export function exportEncryptedBackup(state: GerehAppState, passphrase: string): string {
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const key = pbkdf2(sha256, utf8ToBytes(passphrase), salt, { c: 120_000, dkLen: 32 });
  const plain = utf8ToBytes(JSON.stringify(state));
  const ct = chacha20poly1305(key, nonce, AAD).encrypt(plain);
  const blob: BackupBlob = {
    app: 'gereh',
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: 120_000,
    salt: bytesToBase64Url(salt),
    nonce: bytesToBase64Url(nonce),
    ct: bytesToBase64Url(ct),
    createdAt: Date.now(),
  };
  return JSON.stringify(blob);
}

export function importEncryptedBackup(raw: string, passphrase: string): GerehAppState | null {
  try {
    const blob = JSON.parse(raw) as BackupBlob;
    if (blob.app !== 'gereh' || blob.v !== 1) return null;
    const salt = base64UrlToBytes(blob.salt);
    const key = pbkdf2(sha256, utf8ToBytes(passphrase), salt, {
      c: blob.iterations || 120_000,
      dkLen: 32,
    });
    const plain = chacha20poly1305(key, base64UrlToBytes(blob.nonce), AAD).decrypt(
      base64UrlToBytes(blob.ct)
    );
    return JSON.parse(bytesToUtf8(plain)) as GerehAppState;
  } catch {
    return null;
  }
}
