import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles.css';

const roleNames = { admin: 'Administrator', chairperson: 'Chairperson', treasurer: 'Treasurer', secretary: 'Secretary', auditor: 'Auditor', member: 'Member' };
const pageMeta = {
  dashboard: ['Overview', 'GROUP SNAPSHOT', 'A clear view of your group’s progress.'],
  members: ['Members', 'YOUR CIRCLE', 'People, roles and account status in your group.'],
  savings: ['Savings', 'CONTRIBUTIONS', 'Every contribution, clearly recorded.'],
  loans: ['Loans', 'LOAN PORTFOLIO', 'Track applications and decisions in one place.'],
  'repayment-requests': ['Repayment requests', 'REPAYMENT QUEUE', 'Review requests and record approved payments.'],
  repayments: ['Repayments', 'PAYMENT HISTORY', 'A reliable record of payments received.'],
  fines: ['Fines', 'GROUP FINES', 'Keep fine records visible and up to date.'],
  groups: ['Groups', 'COMMUNITY NETWORK', 'Manage the savings groups in your workspace.'],
  audit: ['Activity log', 'ACCOUNTABILITY', 'A chronological record of account and finance changes.']
};
const roleNav = [
  ['dashboard', '◫', 'Overview'], ['members', '♙', 'Members'], ['savings', '◒', 'Savings'], ['loans', '↗', 'Loans'],
  ['repayment-requests', '↻', 'Repayment requests'], ['repayments', '✓', 'Repayments'], ['fines', '⌁', 'Fines']
];
const defaultApi = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000';
const initialApi = localStorage.getItem('circle.apiBase.v2') || defaultApi;

function money(value) {
  const number = Number(value || 0);
  return Number.isFinite(number) ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(number) : '—';
}
function dateLabel(value) {
  if (!value) return '—';
  const date = new Date(String(value).slice(0, 10) + 'T00:00:00');
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}
function flatten(data, key, idKey) {
  return (data || []).flatMap((member) => (member[key] || []).map((item) => ({ ...item, [idKey]: item[idKey] ?? member.member_id, member_id: member.member_id, member_name: member.member_name })));
}
function App() {
  const [apiBase, setApiBase] = useState(initialApi.replace(/\/+$/, ''));
  const [token, setToken] = useState(sessionStorage.getItem('circle.token') || '');
  const [user, setUser] = useState(null);
  const [groups, setGroups] = useState([]);
  const [groupInfo, setGroupInfo] = useState(null);
  const [groupId, setGroupId] = useState(localStorage.getItem('circle.groupId') || '');
  const [view, setView] = useState('dashboard');
  const [authMode, setAuthMode] = useState('login');
  const [authGroups, setAuthGroups] = useState([]);
  const [authGroupsLoading, setAuthGroupsLoading] = useState(false);
  const [authGroupsError, setAuthGroupsError] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [pageData, setPageData] = useState([]);
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);
  const [modalError, setModalError] = useState('');
  const [toast, setToast] = useState('');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [connected, setConnected] = useState(false);

  const api = useCallback(async (path, options = {}) => {
    if (!apiBase) throw new Error('Set the API base URL before signing in.');
    const headers = { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers };
    let response;
    try { response = await fetch(`${apiBase}${path}`, { ...options, headers, body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body }); }
    catch { setConnected(false); throw new Error('Could not reach the API. Check its URL, network access and CORS settings.'); }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.success === false) {
      if (response.status === 401 && token) logout();
      throw new Error(payload.message || `The request could not be completed (${response.status}).`);
    }
    setConnected(true);
    return payload;
  }, [apiBase, token]);

  const queryGroup = useCallback((extra = {}) => {
    const params = new URLSearchParams({ ...(groupId ? { group_id: groupId } : {}), ...extra });
    return params.toString() ? `?${params}` : '';
  }, [groupId]);

  const toastMessage = (message) => { setToast(message); window.setTimeout(() => setToast(''), 4200); };
  function logout() {
    sessionStorage.removeItem('circle.token'); setToken(''); setUser(null); setGroups([]); setGroupInfo(null); setGroupId(''); setPageData([]); setSummary(null);
  }

  const loadGroups = useCallback(async (currentUser) => {
    if (currentUser.role !== 'admin') {
      setGroups([]); setGroupId(currentUser.group_id == null ? '' : String(currentUser.group_id));
      if (currentUser.group_id != null) {
        try { const result = await api(`/api/groups/${currentUser.group_id}`); setGroupInfo(result.data); }
        catch { setGroupInfo(null); }
      }
      return;
    }
    const result = await api('/api/groups?per_page=100');
    const list = result.data || []; setGroups(list);
    const savedGroup = localStorage.getItem('circle.groupId') || '';
    const preferred = list.some((group) => String(group.id) === savedGroup) ? savedGroup : String(list[0]?.id || '');
    setGroupId(preferred);
    setGroupInfo(list.find((group) => String(group.id) === preferred) || null);
    if (preferred) localStorage.setItem('circle.groupId', preferred);
  }, [api]);

  const restoreSession = useCallback(async () => {
    if (!token || !apiBase) return;
    try {
      const result = await api('/api/me');
      setUser(result.data);
      const path = result.data.role === 'admin' ? '/admin/dashboard' : (window.location.pathname.startsWith('/admin') ? '/dashboard' : window.location.pathname);
      if (path !== window.location.pathname) window.history.replaceState(null, '', path);
    } catch { logout(); }
  }, [api, apiBase, loadGroups, token]);
  useEffect(() => { restoreSession(); }, []); // Restore a saved bearer session once on startup.
  useEffect(() => { if (user) loadGroups(user).catch((loadError) => setError(loadError.message)); }, [user, loadGroups]);
  useEffect(() => {
    if (authMode !== 'register') return undefined;
    let active = true;
    setAuthGroupsLoading(true);
    setAuthGroupsError(false);
    api('/api/public/groups')
      .then((result) => { if (active) setAuthGroups(result.data || []); })
      .catch((loadError) => { if (active) { setAuthGroupsError(true); setAuthMessage(loadError.message); } })
      .finally(() => { if (active) setAuthGroupsLoading(false); });
    return () => { active = false; };
  }, [authMode, api]);

  const loadView = useCallback(async () => {
    if (!user) return;
    if (user.role === 'admin' && !groupId && !['groups','audit'].includes(view)) { setPageData([]); setSummary(null); return; }
    setLoading(true); setError('');
    try {
      if (view === 'dashboard') {
        if (!groupId) { setSummary(null); setPageData([]); return; }
        const [summaryResult, membersResult, savingsResult, loansResult, requestsResult] = await Promise.all([
          api(`/api/reports/group-summary${queryGroup()}`), api(`/api/members${queryGroup()}`), api(`/api/savings${queryGroup()}`),
          api(`/api/loans${queryGroup({ per_page: '100' })}`), api(`/api/repayment-requests${queryGroup()}`)
        ]);
        setSummary(summaryResult.data || {});
        setPageData({ members: membersResult.data || [], savings: savingsResult.data || [], loans: loansResult.data || [], requests: requestsResult.data || [] });
      } else {
        const paths = {
          members: `/api/members${queryGroup()}`, savings: `/api/savings${queryGroup()}`, loans: `/api/loans${queryGroup({ per_page: '100' })}`,
          'repayment-requests': `/api/repayment-requests${queryGroup()}`, repayments: `/api/repayments${queryGroup()}`, fines: `/api/fines${queryGroup()}`,
          groups: '/api/groups?per_page=100', audit: '/api/admin/audit-logs?limit=100'
        };
        const result = await api(paths[view]); setPageData(result.data || []);
      }
    } catch (loadError) { setError(loadError.message); }
    finally { setLoading(false); }
  }, [api, groupId, queryGroup, user, view]);
  useEffect(() => { if (user) loadView(); }, [user, view, groupId]);

  const currentGroup = groups.find((group) => String(group.id) === String(groupId));
  const setCurrentView = (nextView) => { setView(nextView); setMobileMenu(false); };
  const apiUrl = (value) => {
    const clean = String(value || '').trim().replace(/\/+$/, '');
    if (!clean) return '';
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && ['localhost','127.0.0.1'].includes(parsed.hostname))) throw new Error('Use HTTPS for the API URL. HTTP is only allowed for localhost.');
    return clean;
  };

  async function submitAuth(event) {
    event.preventDefault(); setBusy(true); setAuthMessage('');
    const formElement = event.currentTarget;
    const form = Object.fromEntries(new FormData(formElement).entries());
    try {
      if (authMode === 'register') {
        const result = await api('/api/register', { method: 'POST', body: form }); setAuthMessage(result.message || 'Your request was submitted.'); formElement.reset();
      } else {
        const result = await api('/api/login', { method: 'POST', body: { email: form.email, password: form.password } });
        sessionStorage.setItem('circle.token', result.data.token); setToken(result.data.token); setUser(result.data.user);
        setView('dashboard');
        const path = result.data.user.role === 'admin' ? '/admin/dashboard' : (window.location.pathname.startsWith('/admin') ? '/dashboard' : window.location.pathname);
        if (path !== window.location.pathname) window.history.replaceState(null, '', path);
      }
    } catch (authError) { setAuthMessage(authError.message); }
    finally { setBusy(false); }
  }

  const canManageMembers = user && ['admin','chairperson','secretary'].includes(user.role);
  const canDecideLoans = user && ['admin','chairperson'].includes(user.role);
  const canDecideRequests = user?.role === 'chairperson';
  const canRecordRepayments = user?.role === 'treasurer';
  const canAddFine = user && ['admin','chairperson','secretary'].includes(user.role);
  const canUpdateFine = user && ['admin','treasurer'].includes(user.role);

  function openModal(title, description, fields, action, submitLabel = 'Save') { setModalError(''); setModal({ title, description, fields, action, submitLabel }); }
  function defaultDate() { return new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  async function openCreate(kind) {
    try {
      if (kind === 'settings') return openModal('API connection', 'Set the deployed API URL, or keep http://localhost:3000 for local work.', [{ name: 'api_url', label: 'API base URL', value: apiBase, required: false, maxLength: 300 }], async (form) => {
        const base = apiUrl(form.api_url); setApiBase(base); if (base) localStorage.setItem('circle.apiBase.v2', base); else localStorage.removeItem('circle.apiBase.v2');
        if (base !== apiBase && token) logout();
        return { message: 'API address saved.' };
      }, 'Save address');
      if (kind === 'group') return openModal('Create a group', 'Set up a new savings circle.', [
        { name: 'name', label: 'Group name', maxLength: 120 }, { name: 'location', label: 'Location', maxLength: 180 },
        { name: 'meeting_day', label: 'Meeting day', required: false, maxLength: 20 }, { name: 'share_value', label: 'Share value', type: 'number', min: 0, step: '0.01', value: '0' }
      ], (form) => api('/api/groups', { method: 'POST', body: form }));
      if (kind === 'member') return openModal('Add a member', 'New accounts are created as active group members.', [
        { name: 'full_name', label: 'Full name', maxLength: 120 }, { name: 'email', label: 'Email address', type: 'email', maxLength: 190 },
        { name: 'phone', label: 'Phone number', required: false, maxLength: 30 }, { name: 'password', label: 'Temporary password', type: 'password', minLength: 8 },
        { name: 'group_id', label: 'Group', type: 'select', options: (user.role === 'admin' ? groups : [{ id: groupId, name: currentGroup?.name || 'Current group' }]).map((group) => ({ value: group.id, label: group.name })) }
      ], (form) => api('/api/members', { method: 'POST', body: form }));
      if (kind === 'saving') {
        const result = await api('/api/savings/members');
        return openModal('Record a contribution', 'Enter the amount and meeting date.', [
          { name: 'member_id', label: 'Member', type: 'select', options: (result.data || []).map((person) => ({ value: person.member_id, label: person.full_name })) },
          { name: 'amount', label: 'Amount', type: 'number', min: 0.01, step: '0.01' }, { name: 'transaction_date', label: 'Contribution date', type: 'date', value: defaultDate() },
          { name: 'note', label: 'Note', type: 'textarea', required: false, maxLength: 255 }
        ], (form) => api('/api/savings', { method: 'POST', body: form }));
      }
      if (kind === 'loan') {
        const fields = [
          { name: 'principal', label: 'Requested amount', type: 'number', min: 0.01, step: '0.01' }, { name: 'interest_rate', label: 'Interest rate (%)', type: 'number', min: 0, max: 999.99, step: '0.01', value: '5' },
          { name: 'purpose', label: 'Purpose', type: 'textarea', maxLength: 255 }
        ];
        if (user.role !== 'member') {
          const result = await api(`/api/members${queryGroup()}`);
          fields.unshift({ name: 'member_id', label: 'Borrower', type: 'select', options: (result.data || []).filter((person) => person.role === 'member' && person.status === 'active').map((person) => ({ value: person.id, label: `${person.full_name} · #${person.id}` })) });
        }
        return openModal('New loan application', 'Submit an application for review by your group.', fields, (form) => api('/api/loans', { method: 'POST', body: form }));
      }
      if (kind === 'repayment-request') {
        const result = await api(`/api/loans${queryGroup({ status: 'approved', per_page: '100' })}`);
        return openModal('Request a repayment', 'A chairperson reviews the request before it can be recorded.', [
          { name: 'loan_id', label: 'Approved loan', type: 'select', options: (result.data || []).map((loan) => ({ value: loan.id, label: `Loan #${loan.id} · ${loan.member_name} · ${money(loan.principal)}` })) },
          { name: 'amount', label: 'Amount requested', type: 'number', min: 0.01, step: '0.01' }
        ], (form) => api('/api/repayment-requests', { method: 'POST', body: form }));
      }
      if (kind === 'fine') {
        const result = await api(`/api/members${queryGroup()}`);
        return openModal('Assign a fine', 'Record the reason, amount and date.', [
          { name: 'member_id', label: 'Member', type: 'select', options: (result.data || []).filter((person) => person.role === 'member' && person.status === 'active').map((person) => ({ value: person.id, label: person.full_name })) },
          { name: 'reason', label: 'Reason', maxLength: 255 }, { name: 'amount', label: 'Amount', type: 'number', min: 0.01, step: '0.01' }, { name: 'assigned_on', label: 'Date assigned', type: 'date', value: defaultDate() }
        ], (form) => api('/api/fines', { method: 'POST', body: form }));
      }
      if (kind === 'record-payment') return openModal('Record a payment', 'The amount will match the approved repayment request.', [{ name: 'paid_on', label: 'Payment date', type: 'date', value: defaultDate() }], (form) => api('/api/repayments', { method: 'POST', body: { request_id: modal.requestId, paid_on: form.paid_on } }), 'Record payment');
    } catch (openError) { toastMessage(openError.message); }
  }

  async function handleAction(action, row) {
    try {
      if (action === 'member-status') {
        const status = row.status === 'active' ? 'suspended' : 'active'; if (!window.confirm(`${status === 'active' ? 'Approve' : 'Suspend'} this member?`)) return;
        await api(`/api/members/${row.id}/approval`, { method: 'PUT', body: { status } });
      } else if (action === 'loan-approve' || action === 'loan-reject') {
        const status = action === 'loan-approve' ? 'approved' : 'rejected'; if (!window.confirm(`Save this loan as ${status}?`)) return;
        await api(`/api/loans/${row.id}/decision`, { method: 'PUT', body: { status } });
      } else if (action === 'request-approve' || action === 'request-reject') {
        const status = action === 'request-approve' ? 'approved' : 'rejected'; const note = window.prompt('Optional note for this repayment decision:', ''); if (note === null) return;
        await api(`/api/repayment-requests/${row.request_id}/decision`, { method: 'PUT', body: { status, decision_note: note || null } });
      } else if (action === 'fine-paid' || action === 'fine-waived') {
        const status = action === 'fine-paid' ? 'paid' : 'waived'; if (!window.confirm(`Mark this fine as ${status}?`)) return;
        await api(`/api/fines/${row.id}`, { method: 'PUT', body: { status } });
      } else if (action === 'record-payment') {
        openModal('Record a payment', 'The amount will match the approved repayment request.', [{ name: 'paid_on', label: 'Payment date', type: 'date', value: defaultDate() }], (form) => api('/api/repayments', { method: 'POST', body: { request_id: row.request_id, paid_on: form.paid_on } }), 'Record payment'); return;
      }
      toastMessage('Saved successfully.'); await loadView();
    } catch (actionError) { toastMessage(actionError.message); }
  }

  async function submitModal(event) {
    event.preventDefault(); if (!modal) return;
    setBusy(true);
    try {
      const form = Object.fromEntries(new FormData(event.currentTarget).entries());
      const result = await modal.action(form); setModal(null); toastMessage(result?.message || 'Saved successfully.');
      if (view === 'groups' && !modal.fields.some((field) => field.name === 'api_url')) { const resultGroups = await api('/api/groups?per_page=100'); setGroups(resultGroups.data || []); }
      if (!modal.fields.some((field) => field.name === 'api_url')) await loadView();
    } catch (submitError) { setModalError(submitError.message); }
    finally { setBusy(false); }
  }

  const headingActions = useMemo(() => {
    const actions = [];
    if (view === 'members' && canManageMembers) actions.push(['member', 'Add member']);
    if (view === 'savings' && user?.role === 'treasurer') actions.push(['saving', 'Record contribution']);
    if (view === 'loans' && ['admin','chairperson','treasurer','secretary','member'].includes(user?.role)) actions.push(['loan', 'New loan']);
    if (view === 'repayment-requests' && ['member','treasurer'].includes(user?.role)) actions.push(['repayment-request', 'Request repayment']);
    if (view === 'fines' && canAddFine) actions.push(['fine', 'Assign fine']);
    if (view === 'groups' && user?.role === 'admin') actions.push(['group', 'Create group']);
    return actions;
  }, [canAddFine, canManageMembers, user, view]);

  const tableData = useMemo(() => {
    if (view === 'savings') return flatten(pageData, 'savings', 'id').sort((a,b) => String(b.transaction_date).localeCompare(String(a.transaction_date)));
    if (view === 'repayment-requests') return flatten(pageData, 'requests', 'request_id').sort((a,b) => String(b.requested_at).localeCompare(String(a.requested_at)));
    if (view === 'fines') return flatten(pageData, 'fines', 'id').sort((a,b) => String(b.assigned_on).localeCompare(String(a.assigned_on)));
    return Array.isArray(pageData) ? pageData : [];
  }, [pageData, view]);

  function columns() {
    const person = (name, sub) => <span className="table-person"><span className="mini-avatar">{String(name || 'C').trim().split(/\s+/).slice(0,2).map((part)=>part[0]||'').join('').toUpperCase()}</span><span><strong>{name || '—'}</strong><small>{sub || ''}</small></span></span>;
    const pill = (status) => <span className={`pill pill-${status}`}>{status}</span>;
    const actions = (row, list) => <div className="row-actions">{list.map(([name, action, style]) => <button key={action} className={`button button-small ${style}`} type="button" onClick={() => handleAction(action, row)}>{name}</button>)}</div>;
    if (view === 'members') return [
      ['Member', (r) => person(r.full_name, r.email)], ['Phone', (r) => r.phone || '—'], ['Role', (r) => roleNames[r.role] || r.role], ['Status', (r) => pill(r.status)], ['Joined', (r) => dateLabel(r.created_at)],
      ['Actions', (r) => canManageMembers && r.role === 'member' ? actions(r, [[r.status === 'active' ? 'Suspend' : 'Approve','member-status',r.status === 'active' ? 'button-light' : 'button-success']]) : '—']
    ];
    if (view === 'savings') return [['Member',(r)=>person(r.member_name,`Member ID ${r.member_id}`)],['Amount',(r)=><strong>{money(r.amount)}</strong>],['Date',(r)=>dateLabel(r.transaction_date)],['Note',(r)=>r.note || '—'],['Recorded by',(r)=>r.recorded_by || '—']];
    if (view === 'loans') return [['Borrower',(r)=>person(r.member_name,`Loan #${r.id}`)],['Principal',(r)=><strong>{money(r.principal)}</strong>],['Rate',(r)=>`${money(r.interest_rate)}%`],['Purpose',(r)=>r.purpose || '—'],['Requested',(r)=>dateLabel(r.requested_at)],['Status',(r)=>pill(r.status)],['Actions',(r)=>canDecideLoans && r.status === 'pending' ? actions(r,[['Approve','loan-approve','button-success'],['Reject','loan-reject','button-danger']]) : '—']];
    if (view === 'repayment-requests') return [['Borrower',(r)=>person(r.member_name,`Request #${r.request_id}`)],['Loan',(r)=>`#${r.loan_id}`],['Amount',(r)=><strong>{money(r.amount)}</strong>],['Requested',(r)=>dateLabel(r.requested_at)],['Status',(r)=>pill(r.status)],['Actions',(r)=>actions(r,[...(canDecideRequests && r.status==='pending' ? [['Approve','request-approve','button-success'],['Reject','request-reject','button-danger']] : []),...(canRecordRepayments && r.status==='approved' ? [['Record payment','record-payment','button-light']] : [])]) || '—']];
    if (view === 'repayments') return [['Borrower',(r)=>person(r.member_name,`Loan #${r.loan_id}`)],['Amount',(r)=><strong>{money(r.amount)}</strong>],['Paid on',(r)=>dateLabel(r.paid_on)],['Received by',(r)=>r.received_by || '—']];
    if (view === 'fines') return [['Member',(r)=>person(r.member_name,`Fine #${r.id}`)],['Reason',(r)=>r.reason],['Amount',(r)=><strong>{money(r.amount)}</strong>],['Assigned',(r)=>dateLabel(r.assigned_on)],['Status',(r)=>pill(r.status)],['Actions',(r)=>canUpdateFine && r.status==='unpaid' ? actions(r,[['Mark paid','fine-paid','button-success'],['Waive','fine-waived','button-light']]) : '—']];
    if (view === 'groups') return [['Group',(r)=>person(r.name,r.location)],['Meeting day',(r)=>r.meeting_day || '—'],['Share value',(r)=>money(r.share_value)],['Created',(r)=>dateLabel(r.created_at)],['Members',(r)=>r.member_count],['Actions',(r)=><button className="button button-small button-quiet" onClick={()=>{setGroupId(String(r.id));localStorage.setItem('circle.groupId',String(r.id));setCurrentView('dashboard');}}>Open group</button>]];
    if (view === 'audit') return [['Actor',(r)=>person(r.actor_name || 'System',r.user_id ? `Account #${r.user_id}` : 'Unauthenticated')],['Action',(r)=>String(r.action).replaceAll('_',' ')],['Record',(r)=>`${r.entity || 'event'}${r.entity_id ? ` #${r.entity_id}` : ''}`],['Details',(r)=>JSON.stringify(r.details || {})],['Time',(r)=>dateLabel(r.created_at)]];
    return [];
  }

  if (!user) return <div className="auth-screen">
    <div className="auth-art"><div className="auth-brand"><span className="brand-mark">c</span><span>circle<span className="brand-period">.</span></span></div><div className="auth-message"><span className="eyebrow">COMMUNITY FINANCE, MADE CLEAR</span><h1>Small steps.<br/><em>Shared progress.</em></h1><p>One calm place to keep your group’s savings, loans and decisions moving together.</p></div><div className="auth-foot"><span className="tiny-orbit"/> Built for the people who make a circle work.</div></div>
    <main className="auth-panel"><div className="auth-mobile-brand"><span className="brand-mark">c</span><span>circle<span className="brand-period">.</span></span></div><div className="auth-heading"><span className="eyebrow">YOUR GROUP, IN ONE PLACE</span><h2>{authMode === 'login' ? 'Welcome back' : 'Join your circle'}</h2><p>{authMode === 'login' ? 'Sign in to continue to your group workspace.' : 'Submit your details and a group officer will review your request.'}</p></div>
      <form className="form-stack" onSubmit={submitAuth}>{authMode === 'register' && <label className="field">Full name<input name="full_name" autoComplete="name" maxLength="120" required/></label>}<label className="field">Email address<input name="email" type="email" autoComplete="email" required/></label>{authMode === 'register' && <><label className="field">Savings group<select name="group_id" required disabled={authGroupsLoading || !authGroups.length}><option value="">{authGroupsLoading ? 'Loading groups…' : 'Select a group'}</option>{authGroups.map((group)=><option key={group.id} value={group.id}>{group.name} — {group.location}</option>)}</select></label><label className="field">Phone number <span className="optional">Optional</span><input name="phone" autoComplete="tel" maxLength="30"/></label></>}<label className="field">Password<input name="password" type="password" autoComplete={authMode === 'register' ? 'new-password' : 'current-password'} minLength="8" required/></label><button className="button button-primary button-wide" disabled={busy || (authMode === 'register' && (authGroupsLoading || !authGroups.length))}>{busy ? 'Please wait…' : authMode === 'register' ? 'Submit request →' : 'Sign in →'}</button></form>
      {authMode === 'register' && !authGroupsLoading && !authGroupsError && !authGroups.length && <p className="form-message">No savings groups are available yet. Contact an administrator.</p>}
      <p className="form-message" role="status">{authMessage}</p><div className="auth-switch">{authMode === 'login' ? 'New to Circle?' : 'Already approved?'} <button className="text-button" type="button" onClick={()=>{setAuthMode(authMode==='login'?'register':'login');setAuthMessage('');}}>{authMode === 'login' ? 'Request access' : 'Back to sign in'}</button></div>
      <button className="api-link" type="button" onClick={()=>openCreate('settings')}><span className={`status-dot ${connected?'status-good':apiBase?'status-warn':'status-muted'}`}/><span>{apiBase ? `API URL: ${apiBase.replace(/^https?:\/\//,'')}` : 'Configure API connection'}</span> →</button>
    </main>{modal && <Modal modal={modal} busy={busy} onClose={()=>setModal(null)} onSubmit={submitModal}/>}</div>;

  const meta = pageMeta[view] || pageMeta.dashboard;
  const navItems = user.role === 'admin' ? [...roleNav, ['groups','◉','Groups'], ['audit','≪','Activity log']] : roleNav;
  const headings = { members: canManageMembers && ['admin','chairperson','secretary'].includes(user.role), savings: user.role==='treasurer', loans: true, 'repayment-requests': ['member','treasurer'].includes(user.role), fines: canAddFine, groups: user.role==='admin' };
  const displayData = tableData;
  const summaryCards = summary ? [
    ['Active members', summary.active_members, 'People in this group', '♙'], ['Total savings', money(summary.total_savings), 'Recorded contributions', '◒'],
    ['Approved loan principal', money(summary.approved_loan_principal), 'Approved and completed', '↗'], ['Unpaid fines', money(summary.unpaid_fines), 'Awaiting settlement', '⌁']
  ] : [];
  const savingRows = pageData?.savings ? flatten(pageData.savings, 'savings', 'id') : [];
  const pendingLoans = (pageData?.loans || []).filter((loan) => loan.status === 'pending').length;
  const pendingRequests = flatten(pageData?.requests || [], 'requests', 'request_id').filter((request) => request.status === 'pending').length;

  return <div className="app-shell">
    <aside className={`sidebar ${mobileMenu?'mobile-open':''}`}><div className="sidebar-top"><a className="brand" href="#" onClick={(event)=>event.preventDefault()}><span className="brand-mark">c</span><span>circle<span className="brand-period">.</span></span></a><span className="product-tag">GROUP MANAGEMENT</span></div><div className="workspace-label">WORKSPACE</div><nav className="main-nav" aria-label="Main navigation"><button className={`nav-item ${view==='dashboard'?'active':''}`} onClick={()=>setCurrentView('dashboard')}><span className="nav-icon">◫</span>Overview</button><div className="nav-caption">GROUP OPERATIONS</div>{roleNav.slice(1).map(([key,icon,label])=><button key={key} className={`nav-item ${view===key?'active':''}`} onClick={()=>setCurrentView(key)}><span className="nav-icon">{icon}</span>{label}</button>)}{user.role==='admin' && <><div className="nav-caption">ADMINISTRATION</div>{navItems.slice(-2).map(([key,icon,label])=><button key={key} className={`nav-item ${view===key?'active':''}`} onClick={()=>setCurrentView(key)}><span className="nav-icon">{icon}</span>{label}</button>)}</>}</nav><div className="sidebar-bottom"><div className="help-card"><span className="help-icon">✳</span><div><strong>Good groups grow together.</strong><p>Keep your records clear and your circle strong.</p></div></div><button className="profile-button" type="button" onClick={()=>openModal('Signed-in profile','Your access is managed by your group administrator.',[{name:'name',label:'Name',value:user.full_name,readOnly:true},{name:'role',label:'Role',value:roleNames[user.role],readOnly:true}],async()=>({message:'Profile details are read-only.'}),'Done')}><span className="avatar">{(user.full_name||'C').split(/\s+/).slice(0,2).map((word)=>word[0]).join('').toUpperCase()}</span><span className="profile-copy"><strong>{user.full_name}</strong><small>{roleNames[user.role] || user.role}</small></span><span className="profile-more">•••</span></button></div></aside>
    <main className="main-area"><header className="topbar"><button className="icon-button menu-button" aria-label="Open menu" onClick={()=>setMobileMenu(!mobileMenu)}>☰</button><div className="crumbs"><span>Circle</span><span className="crumb-sep">/</span><strong>{meta[0]}</strong></div><div className="top-actions"><span className="connection-status"><i className={`status-dot ${connected?'status-good':apiBase?'status-warn':'status-muted'}`}/><span>{connected?'API connected':'API not connected'}</span></span><button className="icon-button settings-button" aria-label="API settings" onClick={()=>openCreate('settings')}>⚙</button><button className="button button-light button-small" onClick={()=>{logout();}}>Sign out</button></div></header>
      <section className="page-wrap"><div className="page-heading"><div><span className="eyebrow">{meta[1]}</span><h1>{meta[0]}</h1><p>{meta[2]}</p></div><div className="heading-actions">{headings[view] && headingActions.map(([kind,label])=><button key={kind} className="button button-primary" onClick={()=>openCreate(kind)}>+ {label}</button>)}</div></div>
        <div className="group-bar"><div className="group-glyph">⌂</div><div className="group-details"><strong>{currentGroup?.name || groupInfo?.name || (user.role==='admin' ? 'Select a group' : 'Group workspace')}</strong><span>{currentGroup?.location || groupInfo?.location || 'Group workspace'}</span></div>{user.role==='admin' && <label className="group-select-wrap"><span>VIEWING</span><select value={groupId} onChange={(event)=>{setGroupId(event.target.value);if(event.target.value)localStorage.setItem('circle.groupId',event.target.value);setGroupInfo(groups.find((group)=>String(group.id)===event.target.value)||null);}} aria-label="Select group"><option value="">Select a group</option>{groups.map((group)=><option key={group.id} value={group.id}>{group.name}</option>)}</select></label>}<span className="group-status"><i className="status-dot status-good"/>Workspace active</span></div>
        {error && <div className="error-state"><div><strong>Could not load this view</strong><p>{error}</p><button className="button button-light" onClick={loadView}>Try again</button></div></div>}
        {loading && <div className="loading-state">Loading your group records…</div>}
        {!loading && !error && user.role==='admin' && !groupId && !['groups','audit'].includes(view) && <div className="empty-state"><div><strong>Select a group to get started</strong><p>Create a group or choose one from the selector above to view its activity.</p><button className="button button-primary" onClick={()=>setCurrentView('groups')}>Manage groups</button></div></div>}
        {!loading && !error && view==='dashboard' && groupId && summary && <div className="dashboard-content"><div className="metric-grid">{summaryCards.map(([label,value,foot,icon])=><article key={label} className="metric-card"><div className="metric-top"><span>{label}</span><span className="metric-icon">{icon}</span></div><div className="metric-value">{value}</div><div className="metric-foot">{foot}</div></article>)}</div><div className="content-grid"><section className="panel"><div className="panel-head"><div><h3>Savings rhythm</h3><p>Recorded contributions over the last six months</p></div><span className="pill pill-active">6 months</span></div><div className="chart-area"><div className="chart-bars">{Array.from({length:6},(_,index)=>{const month=new Date();month.setDate(1);month.setMonth(month.getMonth()-(5-index));const value=savingRows.filter((row)=>String(row.transaction_date).slice(0,7)===month.toISOString().slice(0,7)).reduce((sum,row)=>sum+Number(row.amount||0),0);const max=Math.max(1,...savingRows.map((row)=>Number(row.amount||0)));return <div className="chart-column" key={index} title={money(value)}><span className="chart-bar" style={{height:`${Math.max(4,Math.round(value/max*100))}%`}}/><span className="chart-label">{new Intl.DateTimeFormat(undefined,{month:'short'}).format(month)}</span></div>;})}</div><div className="chart-legend"><span className="legend-swatch"/>Monthly contributions</div></div></section><section className="panel"><div className="panel-head"><div><h3>Review queue</h3><p>Items waiting for a group decision</p></div><button className="panel-link" onClick={()=>setCurrentView('repayment-requests')}>Open queue →</button></div><div className="queue-summary"><div><span className="queue-number">{pendingLoans+pendingRequests}</span><span className="queue-copy">items to review</span></div><div className="queue-badges"><span className="pill pill-pending">{pendingLoans} loans</span><span className="pill pill-pending">{pendingRequests} repayments</span></div></div><div className="quick-grid">{[['members','♙','View members','People in your group'],['savings','◒','Open savings','Track contributions'],['loans','↗','Review loans','Applications and decisions'],['repayment-requests','↻','Repayment queue','Requests and approvals']].map(([key,icon,title,sub])=><button key={key} className="quick-action" onClick={()=>setCurrentView(key)}><span className="quick-icon">{icon}</span><span><strong>{title}</strong><small>{sub}</small></span></button>)}</div></section></div><div className="content-grid"><section className="panel"><div className="panel-head"><div><h3>Recent contributions</h3><p>Latest savings recorded by your circle</p></div><button className="panel-link" onClick={()=>setCurrentView('savings')}>All savings →</button></div><div className="activity-list">{savingRows.slice(0,5).map((row)=><div className="activity-row" key={row.id}><span className="activity-mark">◒</span><span className="activity-copy"><strong>{row.member_name}</strong><small>{dateLabel(row.transaction_date)}{row.note?` · ${row.note}`:''}</small></span><span className="activity-value">+{money(row.amount)}</span></div>)}{!savingRows.length&&<div className="empty-activity">New contributions will show here when they are recorded.</div>}</div></section><section className="panel"><div className="panel-head"><div><h3>Circle at a glance</h3><p>Membership and lending activity</p></div></div><div className="glance-list"><div className="glance-row"><span>Members listed</span><strong>{pageData.members?.length||0}</strong></div><div className="glance-row"><span>Loan applications</span><strong>{pageData.loans?.length||0}</strong></div><div className="glance-row"><span>Pending approvals</span><strong>{pendingLoans+pendingRequests}</strong></div></div></section></div></div>}
        {!loading && !error && view!=='dashboard' && <Table key={view} title={view==='audit'?'Recent activity':view==='groups'?'Savings groups':({members:'Member directory',savings:'Contribution ledger',loans:'Loan applications','repayment-requests':'Repayment review',repayments:'Payments received',fines:'Fine register'}[view])} subtitle={meta[2]} data={displayData} columns={columns()} />}
      </section></main>
    {modal && <Modal modal={modal} error={modalError} busy={busy} onClose={()=>setModal(null)} onSubmit={submitModal}/>}<div className="toast-region" aria-live="polite">{toast&&<div className="toast">{toast}</div>}</div>
  </div>;
}

function Table({ title, subtitle, data, columns: tableColumns }) {
  const [search, setSearch] = useState('');
  const filtered = data.filter((row) => JSON.stringify(row).toLowerCase().includes(search.toLowerCase()));
  return <section className="panel table-panel"><div className="panel-head"><div><h3>{title}</h3><p>{subtitle}</p></div><label className="search-box"><span aria-hidden="true">⌕</span><input aria-label="Search records" value={search} onChange={(event)=>setSearch(event.target.value)} placeholder="Search records"/></label></div>{filtered.length ? <div className="table-scroll"><table><thead><tr>{tableColumns.map(([label])=><th key={label}>{label}</th>)}</tr></thead><tbody>{filtered.map((row,index)=><tr key={row.id || row.request_id || index}>{tableColumns.map(([label,render])=><td key={label}>{render(row)}</td>)}</tr>)}</tbody></table></div> : <div className="empty-state"><div><strong>There are no records here yet.</strong><p>Records will appear here as your group adds them.</p></div></div>}</section>;
}

function Modal({ modal, error, busy, onClose, onSubmit }) {
  return <div className="modal-backdrop" onMouseDown={(event)=>{if(event.target===event.currentTarget)onClose();}}><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modalTitle"><div className="modal-head"><div><h2 id="modalTitle">{modal.title}</h2><p>{modal.description}</p></div><button className="modal-close" type="button" onClick={onClose} aria-label="Close">×</button></div><form className="modal-form" onSubmit={onSubmit}>{modal.fields.map((field)=><label className="field" key={field.name}>{field.label}{field.type==='select' ? <select name={field.name} required={field.required!==false}>{field.options?.map((option)=><option key={option.value} value={option.value}>{option.label}</option>)}</select> : field.type==='textarea' ? <textarea name={field.name} maxLength={field.maxLength||255} required={field.required!==false} defaultValue={field.value||''}/> : <input name={field.name} type={field.type||'text'} defaultValue={field.value||''} required={field.required!==false} min={field.min} max={field.max} step={field.step} minLength={field.minLength} maxLength={field.maxLength} readOnly={field.readOnly}/>}</label>)}<p className="form-message" role="status">{error}</p><div className="modal-actions"><button className="button button-light" type="button" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={busy}>{busy?'Saving…':modal.submitLabel}</button></div></form></section></div>;
}

createRoot(document.getElementById('root')).render(<App/>);
