export interface ClaimsJwt {
  sub?: string;
  nome?: string;
  email?: string;
  exp?: number;
  iat?: number;
}

// Decodifica Base64URL preservando acentos UTF-8.
export function lerClaims(token: string): ClaimsJwt {
  const meio = token.split('.')[1] ?? '';
  const base64 = meio.replace(/-/g, '+').replace(/_/g, '/');
  const completo = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binario = atob(completo);

  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) {
    bytes[i] = binario.charCodeAt(i);
  }

  let textoJson: string;
  if (typeof TextDecoder !== 'undefined') {
    textoJson = new TextDecoder().decode(bytes);
  } else {
    let percentual = '';
    for (let i = 0; i < bytes.length; i++) {
      percentual += '%' + bytes[i].toString(16).padStart(2, '0');
    }
    textoJson = decodeURIComponent(percentual);
  }

  return JSON.parse(textoJson) as ClaimsJwt;
}

export function tokenExpirado(token: string): boolean {
  try {
    const { exp } = lerClaims(token);
    return !exp || Date.now() / 1000 >= exp;
  } catch {
    return true;
  }
}
