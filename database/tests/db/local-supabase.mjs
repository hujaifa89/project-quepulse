import dns from 'node:dns/promises';
import net from 'node:net';

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isLoopbackIp(ip) {
  const normalized = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (net.isIPv4(normalized)) {
    return normalized.startsWith('127.');
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1') return true;
    if (normalized.startsWith('::ffff:127.')) return true;
    return false;
  }
  return false;
}

export function assertLoopbackSupabaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('SUPABASE_URL is required and must be a loopback URL');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Refusing invalid SUPABASE_URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Refusing unsupported SUPABASE_URL protocol: ${parsed.protocol}`);
  }

  const host = parsed.hostname.toLowerCase();
  if (!LOOPBACK_HOSTNAMES.has(host) && !isLoopbackIp(host)) {
    throw new Error(`Refusing non-loopback SUPABASE_URL host: ${host}`);
  }

  return parsed;
}

export async function assertLoopbackSupabaseUrlResolved(rawUrl, lookupFn = dns.lookup) {
  const parsed = assertLoopbackSupabaseUrl(rawUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();

  if (net.isIP(host)) {
    if (!isLoopbackIp(host)) {
      throw new Error(`Refusing non-loopback SUPABASE_URL IP: ${host}`);
    }
    return parsed;
  }

  const records = await lookupFn(host, { all: true });
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`Refusing SUPABASE_URL host that failed to resolve: ${host}`);
  }

  for (const record of records) {
    if (!record?.address || !isLoopbackIp(record.address)) {
      throw new Error(
        `Refusing SUPABASE_URL host ${host} resolving to non-loopback address ${record?.address ?? 'unknown'}`
      );
    }
  }

  return parsed;
}

export async function loadLocalSupabaseConfig(env = process.env, lookupFn = dns.lookup) {
  const url = env.SUPABASE_URL?.trim();
  const anonKey = env.SUPABASE_ANON_KEY?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url && !anonKey && !serviceRoleKey) {
    return null;
  }

  const parsed = await assertLoopbackSupabaseUrlResolved(url, lookupFn);
  if (!anonKey || !serviceRoleKey) {
    throw new Error(
      'Local DB tests require SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY in env'
    );
  }

  return {
    url: parsed.origin,
    anonKey,
    serviceRoleKey,
  };
}

export async function createSupabaseHttpClient(
  { url, apiKey, accessToken = null },
  { fetchImpl = globalThis.fetch, lookupFn = dns.lookup } = {}
) {
  const parsed = await assertLoopbackSupabaseUrlResolved(url, lookupFn);
  const origin = parsed.origin;

  async function request(pathname, { method = 'GET', body, headers = {} } = {}) {
    await assertLoopbackSupabaseUrlResolved(origin, lookupFn);
    const reqHeaders = {
      apikey: apiKey,
      Authorization: `Bearer ${accessToken ?? apiKey}`,
      ...headers,
    };
    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
    }

    const res = await fetchImpl(`${origin}${pathname}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    let parsedBody = null;
    if (text) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = text;
      }
    }

    return {
      status: res.status,
      ok: res.ok,
      data: res.ok ? parsedBody : null,
      error: res.ok ? null : parsedBody,
      rawText: text,
    };
  }

  return {
    auth: {
      adminCreateUser({ email, password, fullName }) {
        return request('/auth/v1/admin/users', {
          method: 'POST',
          body: {
            email,
            password,
            email_confirm: true,
            user_metadata: { full_name: fullName },
          },
        });
      },
      adminDeleteUser(userId) {
        return request(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
          method: 'DELETE',
        });
      },
      signInWithPassword({ email, password }) {
        return request('/auth/v1/token?grant_type=password', {
          method: 'POST',
          body: { email, password },
        });
      },
    },
    rest: {
      select(table, query = 'select=*') {
        const suffix = query ? `?${query}` : '';
        return request(`/rest/v1/${table}${suffix}`, { method: 'GET' });
      },
      insert(table, payload) {
        return request(`/rest/v1/${table}`, {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: payload,
        });
      },
      update(table, filterQuery, payload) {
        const suffix = filterQuery ? `?${filterQuery}` : '';
        return request(`/rest/v1/${table}${suffix}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: payload,
        });
      },
      delete(table, filterQuery) {
        const suffix = filterQuery ? `?${filterQuery}` : '';
        return request(`/rest/v1/${table}${suffix}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=representation' },
        });
      },
    },
    rpc(fnName, params = {}) {
      return request(`/rest/v1/rpc/${fnName}`, {
        method: 'POST',
        body: params,
      });
    },
  };
}

export async function provisionTwoOrgFixture(config, options = {}) {
  const adminClient = await createSupabaseHttpClient(
    { url: config.url, apiKey: config.serviceRoleKey },
    options
  );
  const anonClient = await createSupabaseHttpClient(
    { url: config.url, apiKey: config.anonKey },
    options
  );

  const runId = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const password = `QpTest!${runId}Aa1`;

  const createdUserIds = [];
  const createdOrgIds = [];

  async function createAndSignInUser(label) {
    const email = `db2.${label}.${runId}@example.test`;
    const created = await adminClient.auth.adminCreateUser({
      email,
      password,
      fullName: `Test ${label}`,
    });
    if (!created.ok || !created.data?.id) {
      throw new Error(`adminCreateUser failed for ${label}: ${JSON.stringify(created.error)}`);
    }
    const userId = created.data.id;
    createdUserIds.push(userId);

    const signedIn = await anonClient.auth.signInWithPassword({ email, password });
    if (!signedIn.ok || !signedIn.data?.access_token) {
      throw new Error(`signInWithPassword failed for ${label}: ${JSON.stringify(signedIn.error)}`);
    }

    const client = await createSupabaseHttpClient(
      {
        url: config.url,
        apiKey: config.anonKey,
        accessToken: signedIn.data.access_token,
      },
      options
    );

    return {
      id: userId,
      email,
      accessToken: signedIn.data.access_token,
      client,
    };
  }

  async function setupOrg(orgKey, orgName) {
    const owner = await createAndSignInUser(`${orgKey}_owner`);
    const receptionist = await createAndSignInUser(`${orgKey}_rec`);

    const orgRes = await owner.client.rpc('create_organization', {
      p_name: orgName,
      p_timezone: 'Asia/Dhaka',
      p_default_service_minutes: 7,
      p_near_turn_threshold: 3,
    });
    if (!orgRes.ok || !orgRes.data?.id) {
      throw new Error(`create_organization failed for ${orgKey}: ${JSON.stringify(orgRes.error)}`);
    }
    const org = orgRes.data;
    createdOrgIds.push(org.id);

    const memberRes = await adminClient.rest.insert('organization_members', {
      org_id: org.id,
      user_id: receptionist.id,
      role: 'receptionist',
    });
    if (!memberRes.ok) {
      throw new Error(`Failed adding receptionist for ${orgKey}: ${JSON.stringify(memberRes.error)}`);
    }

    const sessionRes = await owner.client.rpc('open_session', {
      p_org_id: org.id,
      p_name: `${orgName} Morning`,
      p_idempotency_key: crypto.randomUUID(),
    });
    if (!sessionRes.ok || !sessionRes.data?.session?.id) {
      throw new Error(`open_session failed for ${orgKey}: ${JSON.stringify(sessionRes.error)}`);
    }

    const token1Res = await receptionist.client.rpc('issue_token', {
      p_session_id: sessionRes.data.session.id,
      p_label: `${orgKey} Patient 1`,
      p_idempotency_key: crypto.randomUUID(),
    });
    const token2Res = await receptionist.client.rpc('issue_token', {
      p_session_id: sessionRes.data.session.id,
      p_label: `${orgKey} Patient 2`,
      p_idempotency_key: crypto.randomUUID(),
    });
    if (!token1Res.ok || !token2Res.ok) {
      throw new Error(`issue_token failed for ${orgKey}`);
    }

    // Start token 1, then complete token 1 & start token 2 so service_events + audit_logs have rows
    const adv1 = await receptionist.client.rpc('advance_queue', {
      p_session_id: sessionRes.data.session.id,
      p_action: 'complete',
      p_expected_version: token2Res.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    if (!adv1.ok) {
      throw new Error(`advance_queue #1 failed for ${orgKey}: ${JSON.stringify(adv1.error)}`);
    }
    const adv2 = await receptionist.client.rpc('advance_queue', {
      p_session_id: sessionRes.data.session.id,
      p_action: 'complete',
      p_expected_version: adv1.data.session.version,
      p_idempotency_key: crypto.randomUUID(),
    });
    if (!adv2.ok) {
      throw new Error(`advance_queue #2 failed for ${orgKey}: ${JSON.stringify(adv2.error)}`);
    }

    return {
      org,
      owner,
      receptionist,
      session: adv2.data.session,
      completedToken: token1Res.data.token,
      servingToken: adv2.data.serving_token,
    };
  }

  try {
    const orgA = await setupOrg('orgA', `Alpha Clinic ${runId}`);
    const orgB = await setupOrg('orgB', `Beta Clinic ${runId}`);

    async function cleanup() {
      for (const orgId of createdOrgIds) {
        await adminClient.rest.delete('organizations', `id=eq.${orgId}`);
      }
      for (const userId of createdUserIds) {
        await adminClient.auth.adminDeleteUser(userId);
      }
    }

    return { adminClient, anonClient, orgA, orgB, cleanup };
  } catch (err) {
    for (const orgId of createdOrgIds) {
      await adminClient.rest.delete('organizations', `id=eq.${orgId}`).catch(() => {});
    }
    for (const userId of createdUserIds) {
      await adminClient.auth.adminDeleteUser(userId).catch(() => {});
    }
    throw err;
  }
}
