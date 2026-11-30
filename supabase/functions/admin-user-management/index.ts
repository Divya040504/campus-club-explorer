import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const roles = new Set(['student', 'club_lead', 'admin']);
const usersPerPage = 1000;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function listAllUsers(adminClient: ReturnType<typeof createClient>) {
  const users = [];
  for (let page = 1; page <= 1000; page += 1) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: usersPerPage });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < usersPerPage) return users;
  }
  throw new Error('User list exceeded the supported page limit.');
}

async function getActiveAdminIds(adminClient: ReturnType<typeof createClient>) {
  const [authUsers, profilesResult] = await Promise.all([
    listAllUsers(adminClient),
    adminClient.from('profiles').select('id, role'),
  ]);
  if (profilesResult.error) throw profilesResult.error;

  const authUsersById = new Map(authUsers.map((user) => [user.id, user]));
  return new Set(profilesResult.data.flatMap((profile) => {
    const authUser = authUsersById.get(profile.id);
    const bannedUntil = authUser?.banned_until ? Date.parse(authUser.banned_until) : 0;
    return profile.role === 'admin' && authUser && (!bannedUntil || bannedUntil <= Date.now()) ? [profile.id] : [];
  }));
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error('Required Supabase Edge Function environment variables are missing.');
    return jsonResponse({ error: 'Admin user management is not configured.' }, 500);
  }

  const authorization = request.headers.get('Authorization');
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return jsonResponse({ error: 'Sign in is required.' }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: authError } = await userClient.auth.getUser(accessToken);
  if (authError || !userData.user) return jsonResponse({ error: 'Your session is invalid or expired. Sign in again.' }, 401);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: actorProfile, error: actorError } = await adminClient
    .from('profiles')
    .select('role')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (actorError) {
    console.error('Could not verify admin role:', actorError.message);
    return jsonResponse({ error: 'Could not verify administrator access.' }, 500);
  }
  if (actorProfile?.role !== 'admin') return jsonResponse({ error: 'Administrator access is required.' }, 403);

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return jsonResponse({ error: 'Request body must be valid JSON.' }, 400);
  }
  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    return jsonResponse({ error: 'Request body must be a JSON object.' }, 400);
  }

  const body = parsedBody as { action?: string; userId?: string; role?: string };
  const { action, userId, role } = body;
  if (action === 'list') {
    try {
      const [authUsers, profileResult] = await Promise.all([
        listAllUsers(adminClient),
        adminClient.from('profiles').select('id, full_name, role'),
      ]);
      if (profileResult.error) throw profileResult.error;

      const profilesById = new Map(profileResult.data.map((profile) => [profile.id, profile]));
      const users = authUsers.map((authUser) => {
        const profile = profilesById.get(authUser.id);
        const bannedUntil = authUser.banned_until ? Date.parse(authUser.banned_until) : 0;
        return {
          id: authUser.id,
          email: authUser.email || '',
          full_name: profile?.full_name || authUser.user_metadata?.full_name || '',
          role: profile?.role || 'student',
          is_active: !bannedUntil || bannedUntil <= Date.now(),
        };
      });

      return jsonResponse({ users });
    } catch (error) {
      console.error('Could not load admin user list:', error);
      return jsonResponse({ error: 'Could not load users. Please try again.' }, 500);
    }
  }

  if (!['deactivate', 'reactivate', 'update-role'].includes(action || '')) {
    return jsonResponse({ error: 'Unsupported user management action.' }, 400);
  }
  if (!userId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    return jsonResponse({ error: 'A valid user ID is required.' }, 400);
  }
  if (action === 'deactivate' && userId === userData.user.id) {
    return jsonResponse({ error: 'You cannot deactivate the account you are currently using.' }, 400);
  }
  if (action === 'update-role' && !roles.has(role || '')) {
    return jsonResponse({ error: 'Choose a valid user role.' }, 400);
  }

  const { data: targetProfile, error: targetProfileError } = await adminClient
    .from('profiles')
    .select('id, role')
    .eq('id', userId)
    .maybeSingle();
  if (targetProfileError) {
    console.error('Could not load target profile:', targetProfileError.message);
    return jsonResponse({ error: 'Could not load that user.' }, 500);
  }
  if (!targetProfile) return jsonResponse({ error: 'That user does not exist.' }, 404);

  let targetWasActive = false;
  if (action === 'deactivate' || action === 'reactivate') {
    const { data: targetAuthResult, error: targetAuthError } = await adminClient.auth.admin.getUserById(userId);
    if (targetAuthError) {
      console.error('Could not load target auth user:', targetAuthError.message);
      return jsonResponse({ error: 'Could not load that user account.' }, 500);
    }
    const targetBannedUntil = targetAuthResult.user.banned_until ? Date.parse(targetAuthResult.user.banned_until) : 0;
    targetWasActive = !targetBannedUntil || targetBannedUntil <= Date.now();
    if (action === 'deactivate' && !targetWasActive) {
      return jsonResponse({ success: true, is_active: false });
    }
  }

  if (action === 'update-role') {
    if (targetProfile.role === 'admin' && role !== 'admin') {
      try {
        const activeAdminIds = await getActiveAdminIds(adminClient);
        const targetIsActiveAdmin = activeAdminIds.has(userId);
        if (targetIsActiveAdmin && activeAdminIds.size <= 1) {
          return jsonResponse({ error: 'The last active administrator cannot be demoted.' }, 409);
        }
      } catch (error) {
        console.error('Could not verify active admin count:', error);
        return jsonResponse({ error: 'Could not safely verify administrator access.' }, 500);
      }
    }

    const { error: roleUpdateError } = await adminClient
      .from('profiles')
      .update({ role, updated_at: new Date().toISOString() })
      .eq('id', userId);
    if (roleUpdateError) {
      console.error('Could not update user role:', roleUpdateError.message);
      return jsonResponse(
        { error: roleUpdateError.code === '23514' ? roleUpdateError.message : 'Could not update the user role.' },
        roleUpdateError.code === '23514' ? 409 : 500,
      );
    }
    return jsonResponse({ success: true, role });
  }

  if (action === 'deactivate' && targetProfile.role === 'admin' && targetWasActive) {
    try {
      const activeAdminIds = await getActiveAdminIds(adminClient);
      if (activeAdminIds.has(userId) && activeAdminIds.size <= 1) {
        return jsonResponse({ error: 'The last active administrator cannot be deactivated.' }, 409);
      }
    } catch (error) {
      console.error('Could not verify active admin count:', error);
      return jsonResponse({ error: 'Could not safely verify administrator access.' }, 500);
    }
  }

  const { data: updateData, error: accountUpdateError } = await adminClient.auth.admin.updateUserById(userId, {
    ban_duration: action === 'deactivate' ? '876000h' : 'none',
  });
  if (accountUpdateError) {
    console.error('Could not update auth account status:', accountUpdateError.message);
    return jsonResponse({ error: 'Could not update the account status.' }, 500);
  }

  if (action === 'deactivate' && targetProfile.role === 'admin' && targetWasActive) {
    try {
      const activeAdminIds = await getActiveAdminIds(adminClient);
      if (activeAdminIds.size === 0) {
        const { error: restoreError } = await adminClient.auth.admin.updateUserById(userId, { ban_duration: 'none' });
        if (restoreError) {
          console.error('Could not restore the last active administrator:', restoreError.message);
          return jsonResponse({ error: 'Could not safely deactivate this administrator. Contact your Supabase project owner.' }, 500);
        }
        return jsonResponse({ error: 'The last active administrator cannot be deactivated.' }, 409);
      }
    } catch (error) {
      console.error('Could not verify admins after account deactivation:', error);
      const { error: restoreError } = await adminClient.auth.admin.updateUserById(userId, { ban_duration: 'none' });
      if (restoreError) {
        console.error('Could not restore administrator after verification failed:', restoreError.message);
        return jsonResponse({ error: 'Could not safely complete this change. Contact your Supabase project owner.' }, 500);
      }
      return jsonResponse({ error: 'Could not safely verify administrator access. The account was left active.' }, 500);
    }
  }

  const bannedUntil = updateData.user.banned_until ? Date.parse(updateData.user.banned_until) : 0;
  return jsonResponse({ success: true, is_active: !bannedUntil || bannedUntil <= Date.now() });
});
