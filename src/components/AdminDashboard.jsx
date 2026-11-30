import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { EventsPage } from './EventsPage';
import { ProfilePage } from './ProfilePage';

async function getFunctionErrorMessage(error) {
  if (error.context instanceof Response) {
    try {
      const body = await error.context.clone().json();
      if (body.error) return body.error;
    } catch {
      return error.message;
    }
  }
  return error.message;
}

export function AdminDashboard({ session, onSignOut }) {
  const [profiles, setProfiles] = useState([]);
  const [clubs, setClubs] = useState([]);
  const [events, setEvents] = useState([]);
  const [attendanceRequests, setAttendanceRequests] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [userActionId, setUserActionId] = useState('');
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [isProfileOpen, setIsProfileOpen] = useState(false);

  async function loadAdminData() {
    setIsLoading(true);
    setError('');
    setUsersLoaded(false);
    const [usersResult, clubsResult, eventsResult, attendanceResult] = await Promise.all([
      supabase.functions.invoke('admin-user-management', { body: { action: 'list' } }),
      supabase.from('clubs').select('id, name, lead_id').order('name'),
      supabase.from('events').select('id, title, starts_at, clubs(name)').order('starts_at'),
      supabase.from('event_attendance_requests').select('id, status, events(title, clubs(name)), student:profiles!event_attendance_requests_student_id_fkey(full_name)').order('created_at', { ascending: false }),
    ]);

    const loadErrors = [];
    if (usersResult.error) loadErrors.push(await getFunctionErrorMessage(usersResult.error));
    else if (!usersResult.data?.users) loadErrors.push('The user management service returned an invalid response.');
    else {
      setProfiles(usersResult.data.users);
      setUsersLoaded(true);
    }

    if (clubsResult.error) loadErrors.push(clubsResult.error.message);
    else setClubs(clubsResult.data);
    if (eventsResult.error) loadErrors.push(eventsResult.error.message);
    else setEvents(eventsResult.data);
    if (attendanceResult.error) loadErrors.push(attendanceResult.error.message);
    else setAttendanceRequests(attendanceResult.data);

    if (loadErrors.length > 0) setError(loadErrors.join(' '));
    setIsLoading(false);
  }

  useEffect(() => {
    loadAdminData();
  }, []);

  async function updateRole(profileId, role) {
    setError('');
    setMessage('');
    setUserActionId(profileId);
    const { error: updateError } = await supabase.functions.invoke('admin-user-management', {
      body: { action: 'update-role', userId: profileId, role },
    });

    if (updateError) setError(await getFunctionErrorMessage(updateError));
    else {
      setProfiles((current) => current.map((profile) => profile.id === profileId ? { ...profile, role } : profile));
      setMessage('User role updated.');
    }
    setUserActionId('');
  }

  async function updateAccountStatus(profile, action) {
    if (action === 'deactivate') {
      const confirmed = window.confirm(
        `Deactivate ${profile.full_name || profile.email || 'this account'}? They will no longer be able to sign in. Their profile and activity stay in the system, and an administrator can reactivate the account later.`,
      );
      if (!confirmed) return;
    }

    setError('');
    setMessage('');
    setUserActionId(profile.id);
    const { data, error: statusError } = await supabase.functions.invoke('admin-user-management', {
      body: { action, userId: profile.id },
    });

    if (statusError) setError(await getFunctionErrorMessage(statusError));
    else {
      setProfiles((current) => current.map((user) => user.id === profile.id ? { ...user, is_active: data.is_active } : user));
      setMessage(data.is_active ? 'Account reactivated.' : 'Account deactivated.');
    }
    setUserActionId('');
  }

  async function assignLead(clubId, leadId) {
    setError('');
    setMessage('');
    const { error: updateError } = await supabase
      .from('clubs')
      .update({ lead_id: leadId || null })
      .eq('id', clubId);

    if (updateError) setError(updateError.message);
    else {
      setClubs((current) => current.map((club) => club.id === clubId ? { ...club, lead_id: leadId || null } : club));
      setMessage('Club lead assignment updated.');
    }
  }

  const leadProfiles = profiles.filter((profile) => profile.role === 'club_lead' || profile.role === 'admin');
  const upcomingEvents = events.filter((event) => new Date(event.starts_at) >= new Date());
  const pendingAttendance = attendanceRequests.filter((request) => request.status === 'pending');
  const normalizedUserSearch = userSearch.trim().toLowerCase();
  const filteredProfiles = profiles.filter((profile) => (
    (profile.full_name || '').toLowerCase().includes(normalizedUserSearch)
    || (profile.email || '').toLowerCase().includes(normalizedUserSearch)
  ));
  const roleCounts = {
    student: profiles.filter((profile) => profile.role === 'student' && profile.is_active).length,
    club_lead: profiles.filter((profile) => profile.role === 'club_lead' && profile.is_active).length,
    admin: profiles.filter((profile) => profile.role === 'admin' && profile.is_active).length,
    inactive: profiles.filter((profile) => !profile.is_active).length,
  };
  const activeAdminCount = roleCounts.admin;

  if (isProfileOpen) {
    return <ProfilePage session={session} userRole="admin" onBack={() => setIsProfileOpen(false)} onSignOut={onSignOut} />;
  }

  return (
    <>
      <header className="navbar">
        <a className="brand" href="/" aria-label="Campus Club Explorer home">
          <span className="brand-mark">CC</span>
          <span>Campus Club Explorer</span>
        </a>
        <div className="navbar-actions">
          <button className="profile-button" type="button" onClick={() => setIsProfileOpen(true)} aria-label="Open your profile">
            <span className="profile-button-avatar" aria-hidden="true">U</span>
            <span>Profile</span>
          </button>
          <button className="sign-out-button" type="button" onClick={onSignOut}>Sign out</button>
        </div>
      </header>
      <main className="admin-page">
        <div className="admin-heading">
          <div>
            <p className="eyebrow">Administrator portal</p>
            <h1>Manage your campus community</h1>
          </div>
          <button className="details-button" type="button" onClick={loadAdminData}>Refresh</button>
        </div>
        {error && <p className="form-message error-message" role="alert">{error}</p>}
        {message && <p className="form-message success-message" role="status">{message}</p>}
        {isLoading ? <p className="loading-state">Loading administration data...</p> : (
          <>
            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div><p className="eyebrow">Organization overview</p><h2>Community activity</h2></div>
              </div>
              <div className="profile-stats">
                <div><strong>{profiles.length}</strong><span>Registered users</span></div>
                <div><strong>{clubs.length}</strong><span>Clubs</span></div>
                <div><strong>{upcomingEvents.length}</strong><span>Upcoming events</span></div>
                <div><strong>{pendingAttendance.length}</strong><span>Pending attendance requests</span></div>
              </div>
            </section>
            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div>
                  <p className="eyebrow">Access control</p>
                  <h2>User roles</h2>
                </div>
                <span className="result-count">{usersLoaded ? `${profiles.length} users` : 'Unavailable'}</span>
              </div>
              {usersLoaded ? (
                <>
                  <div className="role-counts" aria-label="User counts by role">
                    <div><strong>{roleCounts.student}</strong><span>Active students</span></div>
                    <div><strong>{roleCounts.club_lead}</strong><span>Active club leads</span></div>
                    <div><strong>{roleCounts.admin}</strong><span>Active administrators</span></div>
                    <div><strong>{roleCounts.inactive}</strong><span>Deactivated accounts</span></div>
                  </div>
                  <label className="admin-user-search">
                    <span>Search users by name or email</span>
                    <input
                      type="search"
                      value={userSearch}
                      onChange={(event) => setUserSearch(event.target.value)}
                      placeholder="Search name or email"
                    />
                  </label>
                  <div className="admin-list">
                    {filteredProfiles.map((profile) => (
                      <div className="admin-row admin-user-row" key={profile.id}>
                        <div>
                          <strong>{profile.full_name || 'Unnamed user'}</strong>
                          <span>{profile.email || 'No email address'}</span>
                          <span className={`account-status ${profile.is_active ? 'active' : 'inactive'}`}>
                            {profile.is_active ? 'Active' : 'Deactivated'}
                          </span>
                        </div>
                        <div className="admin-user-controls">
                          <select
                            aria-label={`Role for ${profile.full_name || profile.email || 'user'}`}
                            value={profile.role}
                            onChange={(event) => updateRole(profile.id, event.target.value)}
                            disabled={userActionId === profile.id}
                          >
                            <option value="student">Student</option>
                            <option value="club_lead">Club lead</option>
                            <option value="admin">Administrator</option>
                          </select>
                          {profile.is_active ? (
                            <button
                              className="account-action-button deactivate"
                              type="button"
                              onClick={() => updateAccountStatus(profile, 'deactivate')}
                              disabled={userActionId === profile.id || profile.id === session.user.id || (profile.role === 'admin' && activeAdminCount <= 1)}
                              title={profile.id === session.user.id ? 'You cannot deactivate your own account' : profile.role === 'admin' && activeAdminCount <= 1 ? 'The last active administrator cannot be deactivated' : 'Deactivate account'}
                            >
                              Deactivate
                            </button>
                          ) : (
                            <button
                              className="account-action-button reactivate"
                              type="button"
                              onClick={() => updateAccountStatus(profile, 'reactivate')}
                              disabled={userActionId === profile.id}
                            >
                              Reactivate
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {filteredProfiles.length === 0 && (
                      <p className="empty-drawer">{profiles.length ? 'No users match that search.' : 'No users found.'}</p>
                    )}
                  </div>
                </>
              ) : (
                <p className="empty-drawer">User management is unavailable until its Supabase Edge Function is deployed.</p>
              )}
            </section>
            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div>
                  <p className="eyebrow">Club ownership</p>
                  <h2>Assign club leads</h2>
                </div>
                <span className="result-count">{clubs.length} clubs</span>
              </div>
              <div className="admin-list">
                {clubs.map((club) => (
                  <div className="admin-row" key={club.id}>
                    <strong>{club.name}</strong>
                    <select value={club.lead_id || ''} onChange={(event) => assignLead(club.id, event.target.value)}>
                      <option value="">No lead assigned</option>
                      {leadProfiles.map((profile) => (
                        <option value={profile.id} key={profile.id} disabled={!profile.is_active}>
                          {profile.full_name || profile.id}{profile.is_active ? '' : ' (Deactivated)'}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </section>
            <section className="admin-panel">
              <div className="admin-panel-heading">
                <div><p className="eyebrow">Event oversight</p><h2>Attendance requests</h2></div>
                <span className="result-count">{attendanceRequests.length} requests</span>
              </div>
              {attendanceRequests.length > 0 ? (
                <div className="admin-list">
                  {attendanceRequests.slice(0, 8).map((request) => (
                    <div className="admin-row" key={request.id}>
                      <div>
                        <strong>{request.student?.full_name || 'Student'}</strong>
                        <span>{request.events?.title} · {request.events?.clubs?.name}</span>
                      </div>
                      <span className={`request-status ${request.status}`}>{request.status}</span>
                    </div>
                  ))}
                </div>
              ) : <p className="empty-drawer">No event attendance requests yet.</p>}
            </section>
          </>
        )}
        <EventsPage session={session} userRole="admin" />
      </main>
    </>
  );
}
