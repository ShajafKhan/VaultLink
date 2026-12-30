function base64UrlToArrayBuffer(input: string): ArrayBuffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials?.create === 'function' &&
    typeof navigator.credentials?.get === 'function'
  );
}

/**
 * Invokes native navigator.credentials.create() with server-provided WebAuthn JSON options.
 */
export async function createPasskeyCredential(
  optionsJson: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const pkc = window.PublicKeyCredential as unknown as {
    parseCreationOptionsFromJSON?: (o: Record<string, unknown>) => PublicKeyCredentialCreationOptions;
  };

  let publicKey: PublicKeyCredentialCreationOptions;
  if (typeof pkc.parseCreationOptionsFromJSON === 'function') {
    publicKey = pkc.parseCreationOptionsFromJSON(optionsJson);
  } else {
    const user = optionsJson.user as { id: string; name: string; displayName: string };
    const exclude = Array.isArray(optionsJson.excludeCredentials)
      ? (optionsJson.excludeCredentials as Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>)
      : undefined;
    publicKey = {
      ...(optionsJson as unknown as PublicKeyCredentialCreationOptions),
      challenge: base64UrlToArrayBuffer(String(optionsJson.challenge)),
      user: {
        ...user,
        id: base64UrlToArrayBuffer(user.id),
      },
      excludeCredentials: exclude?.map((c) => ({
        ...c,
        id: base64UrlToArrayBuffer(c.id),
      })),
    };
  }

  const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  if (!cred) {
    throw new Error('Passkey creation was canceled.');
  }

  const withJson = cred as unknown as { toJSON?: () => Record<string, unknown> };
  if (typeof withJson.toJSON === 'function') {
    return withJson.toJSON();
  }

  const response = cred.response as AuthenticatorAttestationResponse;
  return {
    id: cred.id,
    rawId: arrayBufferToBase64Url(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      attestationObject: arrayBufferToBase64Url(response.attestationObject),
      transports: typeof response.getTransports === 'function' ? response.getTransports() : [],
    },
    clientExtensionResults: cred.getClientExtensionResults(),
  };
}

/**
 * Invokes native navigator.credentials.get() with server-provided WebAuthn JSON options.
 */
export async function getPasskeyAssertion(
  optionsJson: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const pkc = window.PublicKeyCredential as unknown as {
    parseRequestOptionsFromJSON?: (o: Record<string, unknown>) => PublicKeyCredentialRequestOptions;
  };

  let publicKey: PublicKeyCredentialRequestOptions;
  if (typeof pkc.parseRequestOptionsFromJSON === 'function') {
    publicKey = pkc.parseRequestOptionsFromJSON(optionsJson);
  } else {
    const allow = Array.isArray(optionsJson.allowCredentials)
      ? (optionsJson.allowCredentials as Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>)
      : undefined;
    publicKey = {
      ...(optionsJson as unknown as PublicKeyCredentialRequestOptions),
      challenge: base64UrlToArrayBuffer(String(optionsJson.challenge)),
      allowCredentials: allow?.map((c) => ({
        ...c,
        id: base64UrlToArrayBuffer(c.id),
      })),
    };
  }

  const cred = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!cred) {
    throw new Error('Passkey sign-in was canceled.');
  }

  const withJson = cred as unknown as { toJSON?: () => Record<string, unknown> };
  if (typeof withJson.toJSON === 'function') {
    return withJson.toJSON();
  }

  const response = cred.response as AuthenticatorAssertionResponse;
  return {
    id: cred.id,
    rawId: arrayBufferToBase64Url(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      authenticatorData: arrayBufferToBase64Url(response.authenticatorData),
      signature: arrayBufferToBase64Url(response.signature),
      userHandle: response.userHandle ? arrayBufferToBase64Url(response.userHandle) : null,
    },
    clientExtensionResults: cred.getClientExtensionResults(),
  };
}
