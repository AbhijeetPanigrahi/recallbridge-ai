'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icons';
import InfoTooltip from '@/components/InfoTooltip';
import MemoryCard from '@/components/MemoryCard';
import AuthGate from '@/components/AuthGate';
import { useAuth } from '@/components/AuthProvider';
import {
  fetchMemories,
  fetchPeople,
  fetchSessions,
  createMemory,
  updateMemory,
  deleteMemory,
  searchMemories,
  checkMemoryConflict,
  resolveMemoryConflict,
  bulkDeleteMemories,
  type Memory,
  type Person,
  type Session,
  type MemorySearchResult,
  type ConflictCheckResponse,
  type ConflictItem,
} from '@/lib/api';

type Tab = 'summaries' | 'review' | 'approved' | 'rejected';

export default function MemoriesPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<Tab>('summaries');
  const [memories, setMemories] = useState<Memory[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Search & Filtering
  const [search, setSearch] = useState('');
  const [searchResult, setSearchResult] = useState<MemorySearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [personFilter, setPersonFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // Editing Modal / State
  const [editingMemory, setEditingMemory] = useState<Memory | null>(null);
  const [editClaim, setEditClaim] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editPersonId, setEditPersonId] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [reviewPersonAssignments, setReviewPersonAssignments] = useState<Record<string, string>>({});

  // Conflict detection and resolution state
  const [conflictCheckResults, setConflictCheckResults] = useState<Record<string, ConflictCheckResponse>>({});
  const [checkingConflictFor, setCheckingConflictFor] = useState<Record<string, boolean>>({});
  const [confirmReplaceModal, setConfirmReplaceModal] = useState<{
    proposedMemory: Memory;
    conflictItem: ConflictItem;
  } | null>(null);
  const [approvedViewMode, setApprovedViewMode] = useState<'active' | 'superseded'>('active');
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  // Manual creation form
  const [claim, setClaim] = useState('');
  const [personId, setPersonId] = useState('');
  const [category, setCategory] = useState('preference');
  const [busy, setBusy] = useState(false);

  // Bulk deletion states
  const [selectedMemoryIds, setSelectedMemoryIds] = useState<Set<string>>(new Set());
  const [bulkConfirmModal, setBulkConfirmModal] = useState<{
    open: boolean;
    isAll: boolean;
    count: number;
    statusFilter?: string;
    tabLabel: string;
  } | null>(null);
  const [busyDeleting, setBusyDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const loadData = useCallback(async () => {
    if (!user) {
      setMemories([]);
      setPeople([]);
      setSessions([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [m, p, s] = await Promise.all([
        fetchMemories(),
        fetchPeople(),
        fetchSessions(),
      ]);
      setMemories(m);
      setPeople(p);
      setSessions(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load memories and summaries');
    } finally {
      setLoading(false);
    }
  }, [user]);

  const runConflictCheck = useCallback(async (memoryId: string, pId?: string | null, claimVal?: string, catVal?: string) => {
    if (!pId) {
      setConflictCheckResults((prev) => {
        const next = { ...prev };
        delete next[memoryId];
        return next;
      });
      return;
    }
    setCheckingConflictFor((prev) => ({ ...prev, [memoryId]: true }));
    try {
      const res = await checkMemoryConflict({
        proposed_memory_id: memoryId.startsWith('temp-') ? undefined : memoryId,
        person_id: pId,
        claim: claimVal,
        category: catVal,
      });
      setConflictCheckResults((prev) => ({ ...prev, [memoryId]: res }));
    } catch {
      // Fallback silently
    } finally {
      setCheckingConflictFor((prev) => ({ ...prev, [memoryId]: false }));
    }
  }, []);

  const handleAssignPerson = (memory: Memory, targetPersonId: string) => {
    setReviewPersonAssignments((prev) => ({ ...prev, [memory.id]: targetPersonId }));
    if (targetPersonId) {
      void runConflictCheck(memory.id, targetPersonId, memory.claim, memory.category);
    } else {
      setConflictCheckResults((prev) => {
        const next = { ...prev };
        delete next[memory.id];
        return next;
      });
    }
  };

  const handleResolveConflict = async (
    memoryId: string,
    action: 'replace_existing' | 'keep_both' | 'reject_new' | 'defer_review',
    existingMemoryId?: string,
    personIdOverride?: string | null,
  ) => {
    setResolvingId(memoryId);
    setError('');
    try {
      const assignedPerson = personIdOverride !== undefined
        ? personIdOverride
        : (reviewPersonAssignments[memoryId] || null);
      await resolveMemoryConflict(memoryId, action, existingMemoryId, assignedPerson);
      setConfirmReplaceModal(null);
      const actionMsg =
        action === 'replace_existing'
          ? 'Older fact superseded and updated fact verified.'
          : action === 'keep_both'
          ? 'Both facts retained and verified.'
          : action === 'reject_new'
          ? 'Candidate memory rejected.'
          : 'Review deferred. Memory kept in queue.';
      setSuccessMsg(actionMsg);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resolve memory conflict');
    } finally {
      setResolvingId(null);
    }
  };

  const autoCheckedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Proactively check conflicts for proposed memories that already have an attributed person
  useEffect(() => {
    const proposedWithPerson = memories.filter(
      (m) => m.status === 'proposed' && m.person_id && !autoCheckedIdsRef.current.has(m.id)
    );
    if (!proposedWithPerson.length) return;
    for (const m of proposedWithPerson) {
      autoCheckedIdsRef.current.add(m.id);
      void runConflictCheck(m.id, m.person_id, m.claim, m.category);
    }
  }, [memories, runConflictCheck]);

  const approved = memories.filter((m) => m.status === 'approved');
  const proposed = memories.filter((m) => m.status === 'proposed');
  const rejected = memories.filter((m) => m.status === 'rejected');
  const completedSessions = sessions.filter((s) => Boolean(s.summary));

  const personName = (id?: string | null) =>
    people.find((p) => p.id === id)?.display_name ?? 'Personal note';

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!search.trim()) return;
    setSearching(true);
    try {
      const res = await searchMemories(search, personFilter || undefined, categoryFilter || undefined);
      setSearchResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearching(false);
    }
  };

  const clearSearch = () => {
    setSearch('');
    setSearchResult(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claim.trim()) return;
    setBusy(true);
    setError('');
    try {
      await createMemory({
        claim,
        person_id: personId || null,
        category,
        source_type: 'user_entered',
        status: 'approved',
      });
      setClaim('');
      setPersonId('');
      setSuccessMsg('Memory successfully saved to your approved shelf.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save memory');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeStatus = async (memory: Memory, newStatus: 'approved' | 'rejected') => {
    try {
      const selectedPersonId = reviewPersonAssignments[memory.id] !== undefined
        ? reviewPersonAssignments[memory.id] || null
        : memory.person_id || null;

      if (newStatus === 'approved' && selectedPersonId) {
        let conflictInfo = conflictCheckResults[memory.id];
        if (!conflictInfo) {
          try {
            conflictInfo = await checkMemoryConflict({
              proposed_memory_id: memory.id,
              person_id: selectedPersonId,
            });
            setConflictCheckResults((prev) => ({ ...prev, [memory.id]: conflictInfo }));
          } catch {
            // ignore
          }
        }
        if (conflictInfo?.has_conflicts) {
          setError('A potential contradiction or update was detected for this person. Please review the conflict options below before approving.');
          return;
        }
      }

      await updateMemory(memory.id, {
        status: newStatus,
        person_id: newStatus === 'approved' ? selectedPersonId : null,
      });
      setSuccessMsg(
        newStatus === 'approved'
          ? 'Fact approved and verified.'
          : 'Candidate rejected and archived.'
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update memory status');
    }
  };

  const handleOpenEdit = (m: Memory) => {
    setEditingMemory(m);
    setEditClaim(m.claim);
    setEditCategory(m.category);
    setEditPersonId(m.person_id || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMemory || !editClaim.trim()) return;
    setSavingEdit(true);
    try {
      const trimmedClaim = editClaim.trim();
      const targetPid = editPersonId ? editPersonId : null;

      if (editingMemory.status === 'proposed' && targetPid) {
        const conflictInfo = await checkMemoryConflict({
          person_id: targetPid,
          claim: trimmedClaim,
          category: editCategory,
        }).catch(() => null);

        if (conflictInfo?.has_conflicts) {
          await updateMemory(editingMemory.id, {
            claim: trimmedClaim,
            category: editCategory,
            person_id: targetPid,
            status: 'proposed',
          });
          setConflictCheckResults((prev) => ({ ...prev, [editingMemory.id]: conflictInfo }));
          setEditingMemory(null);
          setError('Edits saved, but a potential conflict with an existing fact was detected. Please resolve it below before approving.');
          await loadData();
          return;
        }
      }

      await updateMemory(editingMemory.id, {
        claim: trimmedClaim,
        category: editCategory,
        person_id: targetPid,
        status: 'approved',
      });
      setEditingMemory(null);
      setSuccessMsg('Fact updated and approved.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save edits');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (m: Memory) => {
    if (!window.confirm(`Permanently delete this memory: "${m.claim}"?`)) return;
    try {
      await deleteMemory(m.id);
      setSelectedMemoryIds((prev) => {
        const next = new Set(prev);
        next.delete(m.id);
        return next;
      });
      setSuccessMsg('Memory deleted.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete memory');
    }
  };

  const toggleSelectMemory = (id: string) => {
    setSelectedMemoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllVisible = (list: Memory[]) => {
    const listIds = list.map((m) => m.id);
    const allSelected = listIds.length > 0 && listIds.every((id) => selectedMemoryIds.has(id));
    setSelectedMemoryIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        listIds.forEach((id) => next.delete(id));
      } else {
        listIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedMemoryIds(new Set());
  };

  const handleExecuteBulkDelete = async () => {
    if (!bulkConfirmModal) return;
    setBusyDeleting(true);
    setError('');
    try {
      const res = await bulkDeleteMemories({
        memory_ids: bulkConfirmModal.isAll ? undefined : Array.from(selectedMemoryIds),
        delete_all: bulkConfirmModal.isAll,
        status: bulkConfirmModal.statusFilter,
        confirm: true,
      });
      setSelectedMemoryIds(new Set());
      setBulkConfirmModal(null);
      setConfirmText('');
      setSuccessMsg(`Permanently deleted ${res.deleted_count ?? 0} memories.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk deletion failed');
    } finally {
      setBusyDeleting(false);
    }
  };

  // Filtered views
  const filteredApproved = approved.filter((m) => {
    if (personFilter && m.person_id !== personFilter) return false;
    if (categoryFilter && m.category !== categoryFilter) return false;
    return true;
  });

  const filteredSessions = completedSessions.filter((s) => {
    if (personFilter && !s.participant_person_ids?.includes(personFilter)) return false;
    return true;
  });

  return (
    <AuthGate
      title="Memory Shelf & Summaries"
      description="Review candidate memories, resolve semantic conflicts, and browse verified facts preserved in your private workspace."
      icon="memory"
    >
      <div className="page-toolbar">
        <div>
          <h2>Memory Shelf & Summaries</h2>
          <p style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            Conversation summaries and verified facts.
            <InfoTooltip content="Candidate facts are extracted with verbatim quotes and speaker attributions from sessions. Only approved facts surface during live conversations." />
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span className="mode-pill">
            <span className="status-dot ok" /> {approved.length} approved · {completedSessions.length} summaries
          </span>
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>Dismiss</button>
        </div>
      )}

      {successMsg && (
        <div
          style={{
            background: 'var(--success-surface)',
            border: '1px solid var(--success-border)',
            color: 'var(--success)',
            borderRadius: 'var(--radius-md)',
            padding: '12px 16px',
            marginBottom: 20,
            fontSize: 13,
            fontWeight: 500,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>✓ {successMsg}</span>
          <button
            type="button"
            style={{ border: 'none', background: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}
            onClick={() => setSuccessMsg('')}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Natural Language Query Search */}
      <form className="search-form" onSubmit={handleSearch}>
        <div className="search-input-wrap">
          <Icon name="search" size={18} />
          <input
            aria-label="Search memories and summaries"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search verified memories and session summaries… (e.g. 'Priya chai' or 'Bengaluru')"
          />
        </div>
        <button type="submit" className="primary-button" disabled={searching}>
          {searching ? 'Searching…' : 'Search All'}
        </button>
      </form>

      {/* Search results display */}
      {searchResult && (
        <div style={{ marginBottom: 28, background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)', padding: 20, boxShadow: 'var(--shadow-xs)' }}>
          <div className="results-title" style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>
              Search Results ({searchResult.results.length} memories, {searchResult.session_results?.length ?? 0} summaries)
            </strong>
            <button type="button" onClick={clearSearch} style={{ cursor: 'pointer', color: 'var(--primary)', border: 'none', background: 'none', fontSize: 13, fontWeight: 600 }}>
              Clear search
            </button>
          </div>

          {searchResult.session_results && searchResult.session_results.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 10 }}>
                Matched Conversation Summaries
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                {searchResult.session_results.map((sr) => (
                  <div
                    key={sr.id}
                    style={{
                      background: 'var(--canvas)',
                      border: '1px solid var(--line)',
                      borderRadius: 'var(--radius-md)',
                      padding: 14,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                        Session on {new Date(sr.started_at).toLocaleDateString()}
                        {sr.participant_names.length > 0 && ` with ${sr.participant_names.join(', ')}`}
                      </span>
                      <Link href={`/sessions/${sr.id}`} style={{ fontSize: 12, color: 'var(--primary)', textDecoration: 'none', fontWeight: 600 }}>
                        View full session →
                      </Link>
                    </div>
                    <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                      {sr.summary}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {searchResult.results.length > 0 ? (
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 10 }}>
                Matched Facts
              </div>
              <div className="memory-grid">
                {searchResult.results.map((m, i) => (
                  <MemoryCard
                    key={m.id}
                    memory={m}
                    name={m.person_name || personName(m.person_id)}
                    tone={['peach', 'lilac', 'mint'][i % 3]}
                    onEdit={handleOpenEdit}
                    onDelete={handleDelete}
                  />
                ))}
              </div>
            </div>
          ) : (
            !searchResult.session_results?.length && (
              <div className="quiet-empty" style={{ fontSize: 13, color: 'var(--text-muted)', padding: 18 }}>
                No memories or summaries matched &ldquo;{search}&rdquo;.
              </div>
            )
          )}
        </div>
      )}

      {/* Tabs navigation */}
      <div
        style={{
          display: 'flex',
          gap: 6,
          background: 'var(--surface)',
          padding: 6,
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--line)',
          marginBottom: 20,
          flexWrap: 'wrap',
          boxShadow: 'var(--shadow-xs)',
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('summaries')}
          style={{
            border: 'none',
            background: activeTab === 'summaries' ? 'var(--primary-surface)' : 'transparent',
            color: activeTab === 'summaries' ? 'var(--primary)' : 'var(--text-secondary)',
            fontWeight: activeTab === 'summaries' ? 700 : 500,
            padding: '8px 16px',
            borderRadius: 'var(--radius-md)',
            fontSize: 13,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            transition: 'all 0.16s ease',
            borderBottom: activeTab === 'summaries' ? '2px solid var(--primary)' : '2px solid transparent',
          }}
        >
          <Icon name="clock" size={15} /> Conversation Summaries
          <span style={{ fontSize: 11, background: activeTab === 'summaries' ? 'var(--surface)' : 'var(--surface-subtle)', borderRadius: 'var(--radius-full)', padding: '2px 8px', color: activeTab === 'summaries' ? 'var(--primary)' : 'var(--text-muted)', fontWeight: 700 }}>
            {completedSessions.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('review')}
          style={{
            border: 'none',
            background: activeTab === 'review' ? 'var(--primary-surface)' : 'transparent',
            color: activeTab === 'review' ? 'var(--primary)' : 'var(--text-secondary)',
            fontWeight: activeTab === 'review' ? 700 : 500,
            padding: '8px 16px',
            borderRadius: 'var(--radius-md)',
            fontSize: 13,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            transition: 'all 0.16s ease',
            borderBottom: activeTab === 'review' ? '2px solid var(--primary)' : '2px solid transparent',
          }}
        >
          <Icon name="spark" size={15} /> Needs Review
          {proposed.length > 0 && (
            <span style={{ fontSize: 11, background: 'var(--warning-surface)', border: '1px solid var(--warning-border)', borderRadius: 'var(--radius-full)', padding: '2px 8px', color: 'var(--warning)', fontWeight: 700 }}>
              {proposed.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('approved')}
          style={{
            border: 'none',
            background: activeTab === 'approved' ? 'var(--primary-surface)' : 'transparent',
            color: activeTab === 'approved' ? 'var(--primary)' : 'var(--text-secondary)',
            fontWeight: activeTab === 'approved' ? 700 : 500,
            padding: '8px 16px',
            borderRadius: 'var(--radius-md)',
            fontSize: 13,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            transition: 'all 0.16s ease',
            borderBottom: activeTab === 'approved' ? '2px solid var(--primary)' : '2px solid transparent',
          }}
        >
          <Icon name="memory" size={15} /> Approved Facts
          <span style={{ fontSize: 11, background: activeTab === 'approved' ? 'var(--surface)' : 'var(--surface-subtle)', borderRadius: 'var(--radius-full)', padding: '2px 8px', color: activeTab === 'approved' ? 'var(--primary)' : 'var(--text-muted)', fontWeight: 700 }}>
            {approved.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('rejected')}
          style={{
            border: 'none',
            background: activeTab === 'rejected' ? 'var(--primary-surface)' : 'transparent',
            color: activeTab === 'rejected' ? 'var(--primary)' : 'var(--text-secondary)',
            fontWeight: activeTab === 'rejected' ? 700 : 500,
            padding: '8px 16px',
            borderRadius: 'var(--radius-md)',
            fontSize: 13,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            transition: 'all 0.16s ease',
            borderBottom: activeTab === 'rejected' ? '2px solid var(--primary)' : '2px solid transparent',
          }}
        >
          Rejected History
          <span style={{ fontSize: 11, background: 'var(--surface-subtle)', borderRadius: 'var(--radius-full)', padding: '2px 8px', color: 'var(--text-muted)', fontWeight: 650 }}>
            {rejected.length}
          </span>
        </button>
      </div>

      {/* Filter toolbar */}
      {(activeTab === 'summaries' || activeTab === 'approved') && (
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 20, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 500 }}>Filter by:</span>
          <select
            value={personFilter}
            onChange={(e) => setPersonFilter(e.target.value)}
            style={{ fontSize: 13, padding: '6px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--line)', background: 'var(--surface)' }}
          >
            <option value="">All People</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.display_name}
              </option>
            ))}
          </select>
          {activeTab === 'approved' && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              style={{ fontSize: 13, padding: '6px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--line)', background: 'var(--surface)' }}
            >
              <option value="">All Categories</option>
              <option value="preference">Preference</option>
              <option value="relationship">Relationship</option>
              <option value="important_event">Important event</option>
              <option value="routine">Routine</option>
              <option value="other">Other</option>
            </select>
          )}
          {(personFilter || categoryFilter) && (
            <button
              type="button"
              onClick={() => {
                setPersonFilter('');
                setCategoryFilter('');
              }}
              style={{ fontSize: 12, border: 'none', background: 'none', color: 'var(--primary)', cursor: 'pointer', textDecoration: 'underline' }}
            >
              Reset filters
            </button>
          )}
        </div>
      )}

      {/* TAB 1: CONVERSATION SUMMARIES */}
      {activeTab === 'summaries' && (
        <div>
          <div style={{ display: 'grid', gap: 14 }}>
            {filteredSessions.map((s) => (
              <article
                key={s.id}
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '20px 22px',
                  boxShadow: 'var(--shadow-xs)',
                  transition: 'all 0.2s ease',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <span className="status-dot ok" />
                      <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>
                        Conversation on {new Date(s.started_at).toLocaleDateString(undefined, {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </strong>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        at {new Date(s.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    {s.participant_names && s.participant_names.length > 0 && (
                      <div style={{ fontSize: 12.5, color: 'var(--primary)', fontWeight: 550 }}>
                        Participants: <strong>{s.participant_names.join(', ')}</strong>
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ fontSize: 11, background: 'var(--success-surface)', color: 'var(--success)', border: '1px solid var(--success-border)', padding: '3px 9px', borderRadius: 'var(--radius-full)', fontWeight: 650 }}>
                      ✓ Verified Summary
                    </span>
                    <Link
                      href={`/sessions/${s.id}`}
                      className="primary-button"
                      style={{ textDecoration: 'none', fontSize: 12, padding: '5px 12px', minHeight: 32 }}
                    >
                      View session transcript & facts →
                    </Link>
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--surface-subtle)',
                    border: '1px solid var(--line)',
                    borderLeft: '3px solid var(--primary)',
                    borderRadius: 'var(--radius-md)',
                    padding: '12px 16px',
                    fontSize: 13.5,
                    lineHeight: 1.6,
                    color: 'var(--text-primary)',
                  }}
                >
                  {s.summary}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12, fontSize: 11.5, color: 'var(--text-muted)' }}>
                  <span>
                    Linked facts: <b>{s.memory_count ?? 0}</b> · Spoken segments: <b>{s.transcript_segment_count ?? 0}</b>
                  </span>
                  <span>Audio was never stored · Transcript persisted per consent</span>
                </div>
              </article>
            ))}

            {!filteredSessions.length && !loading && (
              <div className="quiet-empty" style={{ textAlign: 'center', padding: '40px 24px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)' }}>
                <div style={{ fontSize: 28, marginBottom: 10 }}>📝</div>
                <strong style={{ fontSize: 15, color: 'var(--text-primary)' }}>No conversation summaries found.</strong>
                <p style={{ margin: '8px auto 16px', maxWidth: 400, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                  When you stop a live session in the Live Assistant and click &ldquo;Summarize & Extract Memories&rdquo;, your AI conversation summary will be safely stored and listed here.
                </p>
                <Link href="/assistant" style={{ textDecoration: 'none' }}>
                  <button type="button" className="primary-button">
                    <Icon name="mic" size={16} /> Open Live Assistant
                  </button>
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: NEEDS REVIEW */}
      {activeTab === 'review' && (
        <div>
          <div style={{ marginBottom: 16 }}>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
              The following candidate memories were proposed by Gemini from your conversation transcripts. Each fact requires your explicit confirmation before it is used for live reminders.
            </p>
          </div>

          {/* Bulk Action Bar for Review */}
          {proposed.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                background: 'var(--surface)',
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius-md)',
                padding: '10px 16px',
                marginBottom: 18,
                boxShadow: 'var(--shadow-xs)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={proposed.length > 0 && proposed.every((m) => selectedMemoryIds.has(m.id))}
                    onChange={() => handleSelectAllVisible(proposed)}
                    style={{ width: 16, height: 16, accentColor: 'var(--primary)', cursor: 'pointer' }}
                  />
                  Select all visible ({proposed.length})
                </label>
                {selectedMemoryIds.size > 0 && (
                  <span style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 700 }}>
                    ({proposed.filter((m) => selectedMemoryIds.has(m.id)).length} selected)
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {proposed.some((m) => selectedMemoryIds.has(m.id)) && (
                  <>
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-muted)',
                        fontSize: 12,
                        cursor: 'pointer',
                        padding: '6px 8px',
                      }}
                    >
                      Clear selection
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBulkConfirmModal({
                          open: true,
                          isAll: false,
                          count: proposed.filter((m) => selectedMemoryIds.has(m.id)).length,
                          statusFilter: 'proposed',
                          tabLabel: 'proposed candidate memories',
                        })
                      }
                      style={{
                        background: 'var(--danger-surface)',
                        color: 'var(--danger)',
                        border: '1px solid var(--danger-border)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '6px 14px',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <Icon name="trash" size={14} />
                      Delete Selected ({proposed.filter((m) => selectedMemoryIds.has(m.id)).length})
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setBulkConfirmModal({
                      open: true,
                      isAll: true,
                      count: proposed.length,
                      statusFilter: 'proposed',
                      tabLabel: 'all proposed candidate memories',
                    })
                  }
                  className="subtle-danger"
                  style={{ fontSize: 12, cursor: 'pointer', padding: '6px 12px' }}
                >
                  Delete all proposed…
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gap: 14 }}>
            {proposed.map((m) => {
              const currentAssignedPersonId = reviewPersonAssignments[m.id] !== undefined
                ? reviewPersonAssignments[m.id]
                : (m.person_id || '');
              const conflictData = conflictCheckResults[m.id];
              const isChecking = checkingConflictFor[m.id];

              return (
                <article
                  className="review-card"
                  key={m.id}
                  style={{
                    padding: 18,
                    borderRadius: 'var(--radius-lg)',
                    border: selectedMemoryIds.has(m.id) ? '2px solid var(--primary)' : '1px solid var(--line)',
                    background: selectedMemoryIds.has(m.id) ? 'var(--primary-surface)' : 'var(--surface)',
                    boxShadow: 'var(--shadow-xs)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <input
                        type="checkbox"
                        checked={selectedMemoryIds.has(m.id)}
                        onChange={() => toggleSelectMemory(m.id)}
                        style={{ cursor: 'pointer', width: 16, height: 16, accentColor: 'var(--primary)' }}
                        title="Select for bulk action"
                      />
                      <span className="review-label" style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.5 }}>
                        {m.source_type.toUpperCase()} · PROPOSED CANDIDATE{m.speaker_id ? ` · ${m.speaker_id}` : ''}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <label htmlFor={`assign-mem-${m.id}`} style={{ fontSize: 12, color: 'var(--text-muted)' }}>Assign to:</label>
                      <select
                        id={`assign-mem-${m.id}`}
                        style={{ fontSize: 12, padding: '5px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--line)', background: 'var(--surface)' }}
                        value={currentAssignedPersonId}
                        onChange={(e) => handleAssignPerson(m, e.target.value)}
                      >
                        <option value="">Personal note (no person)</option>
                        {people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.display_name} {m.person_name_mentioned?.toLowerCase() === p.display_name.toLowerCase() ? '(Suggested)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', margin: '12px 0 8px', lineHeight: 1.5 }}>{m.claim}</p>
                  {m.evidence_quote && (
                    <div className="review-source" style={{ background: 'var(--canvas)', padding: '10px 14px', borderRadius: 'var(--radius-sm)', borderLeft: '3px solid var(--primary)', margin: '10px 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                      Evidence quote: <em>&ldquo;{m.evidence_quote}&rdquo;</em>
                    </div>
                  )}

                  {isChecking && (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="status-dot ok" /> Checking for conflicts with existing facts…
                    </div>
                  )}

                  {/* Conflict Detection Warning Box */}
                  {conflictData?.has_conflicts && (
                    <div
                      style={{
                        marginTop: 14,
                        background: 'var(--butter)',
                        border: '1px solid var(--butter-border)',
                        borderRadius: 'var(--radius-md)',
                        padding: 16,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                        <span style={{ fontSize: 16 }}>⚠️</span>
                        <strong style={{ fontSize: 13, color: 'var(--butter-text)' }}>
                          Potential Fact Conflict Detected ({conflictData.conflicts.length})
                        </strong>
                      </div>

                      {conflictData.conflicts.map((conflict, cIdx) => (
                        <div
                          key={cIdx}
                          style={{
                            background: 'var(--surface)',
                            border: '1px solid var(--line)',
                            borderRadius: 'var(--radius-sm)',
                            padding: 14,
                            marginTop: 10,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                textTransform: 'uppercase',
                                padding: '3px 9px',
                                borderRadius: 'var(--radius-full)',
                                letterSpacing: 0.4,
                                background:
                                  conflict.relationship === 'contradiction'
                                    ? 'var(--danger-surface)'
                                    : conflict.relationship === 'supersedes'
                                    ? 'var(--info-surface)'
                                    : 'var(--butter)',
                                color:
                                  conflict.relationship === 'contradiction'
                                    ? 'var(--danger)'
                                    : conflict.relationship === 'supersedes'
                                    ? 'var(--info)'
                                    : 'var(--butter-text)',
                                border: `1px solid ${
                                  conflict.relationship === 'contradiction'
                                    ? 'var(--danger-border)'
                                    : conflict.relationship === 'supersedes'
                                    ? 'var(--info-border)'
                                    : 'transparent'
                                }`,
                              }}
                            >
                              {conflict.relationship.replace('_', ' ')}
                            </span>
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              Confidence: {Math.round(conflict.confidence * 100)}%
                            </span>
                          </div>

                          <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '6px 0 10px', fontStyle: 'italic', lineHeight: 1.5 }}>
                            &ldquo;{conflict.explanation}&rdquo;
                          </p>

                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '1fr 1fr',
                              gap: 12,
                              fontSize: 12,
                              background: 'var(--canvas)',
                              padding: 12,
                              borderRadius: 'var(--radius-sm)',
                              marginBottom: 12,
                            }}
                          >
                            <div style={{ borderRight: '1px solid var(--line)', paddingRight: 10 }}>
                              <span style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: 0.5 }}>
                                Existing Approved Fact:
                              </span>
                              <div style={{ color: 'var(--text-primary)', fontWeight: 600, marginTop: 4, fontSize: 13 }}>
                                {conflict.existing_claim}
                              </div>
                              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                                Category: {conflict.existing_category}
                              </div>
                            </div>
                            <div>
                              <span style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: 0.5 }}>
                                Newly Proposed Fact:
                              </span>
                              <div style={{ color: 'var(--text-primary)', fontWeight: 600, marginTop: 4, fontSize: 13 }}>
                                {m.claim}
                              </div>
                              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                                Category: {m.category}
                              </div>
                            </div>
                          </div>

                          {/* 4 Explicit Resolution Actions */}
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                            <button
                              type="button"
                              className="primary-button"
                              style={{ fontSize: 12, padding: '6px 12px', minHeight: 30 }}
                              disabled={resolvingId === m.id}
                              onClick={() => setConfirmReplaceModal({ proposedMemory: m, conflictItem: conflict })}
                            >
                              🔄 Replace Older Fact
                            </button>
                            <button
                              type="button"
                              className="outline-button"
                              style={{ fontSize: 12, padding: '6px 12px', minHeight: 30 }}
                              disabled={resolvingId === m.id}
                              onClick={() => handleResolveConflict(m.id, 'keep_both')}
                            >
                              🤝 Keep Both Facts
                            </button>
                            <button
                              type="button"
                              className="reject-button"
                              style={{ fontSize: 12, padding: '6px 12px', minHeight: 30 }}
                              disabled={resolvingId === m.id}
                              onClick={() => handleResolveConflict(m.id, 'reject_new')}
                            >
                              ✕ Reject New Candidate
                            </button>
                            <button
                              type="button"
                              className="text-button"
                              style={{ fontSize: 12, padding: '6px 12px', minHeight: 30 }}
                              disabled={resolvingId === m.id}
                              onClick={() => handleResolveConflict(m.id, 'defer_review')}
                            >
                              ⏱ Defer Review
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="review-actions" style={{ marginTop: 14 }}>
                    <button
                      type="button"
                      className="approve-button"
                      disabled={Boolean(conflictData?.has_conflicts)}
                      title={conflictData?.has_conflicts ? 'Please choose a resolution option above' : undefined}
                      onClick={() => void handleChangeStatus(m, 'approved')}
                    >
                      <Icon name="check" size={15} /> Approve fact
                    </button>
                    <button
                      type="button"
                      className="outline-button"
                      style={{ fontSize: 12, padding: '6px 14px' }}
                      onClick={() => handleOpenEdit(m)}
                    >
                      Edit & approve…
                    </button>
                    <button
                      type="button"
                      className="reject-button"
                      onClick={() => void handleChangeStatus(m, 'rejected')}
                    >
                      Reject
                    </button>
                  </div>
                </article>
              );
            })}

            {!proposed.length && (
              <div className="quiet-empty" style={{ textAlign: 'center', padding: '36px 20px' }}>
                <div style={{ fontSize: 24, marginBottom: 8, color: 'var(--success)' }}>✓</div>
                <strong style={{ fontSize: 13, color: 'var(--text-primary)' }}>You are completely caught up.</strong>
                <p style={{ margin: '6px auto', maxWidth: 360, fontSize: 11, color: 'var(--text-muted)' }}>
                  No candidate memories are pending your review. New proposed memories will appear here following conversation summarization.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: APPROVED MEMORIES */}
      {activeTab === 'approved' && (
        <div>
          {/* Sub-view toggle for active vs superseded */}
          <div style={{ display: 'flex', gap: 10, marginBottom: 18 }}>
            <button
              type="button"
              onClick={() => {
                setApprovedViewMode('active');
                setSelectedMemoryIds(new Set());
              }}
              style={{
                padding: '8px 16px',
                borderRadius: 'var(--radius-full)',
                fontSize: 13,
                fontWeight: 600,
                border: '1px solid',
                borderColor: approvedViewMode === 'active' ? 'var(--primary)' : 'var(--line)',
                background: approvedViewMode === 'active' ? 'var(--primary)' : 'var(--surface-subtle)',
                color: approvedViewMode === 'active' ? '#ffffff' : 'var(--text-secondary)',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              Active Verified Facts ({filteredApproved.filter((m) => !m.superseded_by_memory_id).length})
            </button>
            <button
              type="button"
              onClick={() => {
                setApprovedViewMode('superseded');
                setSelectedMemoryIds(new Set());
              }}
              style={{
                padding: '8px 16px',
                borderRadius: 'var(--radius-full)',
                fontSize: 13,
                fontWeight: 600,
                border: '1px solid',
                borderColor: approvedViewMode === 'superseded' ? 'var(--primary)' : 'var(--line)',
                background: approvedViewMode === 'superseded' ? 'var(--primary)' : 'var(--surface-subtle)',
                color: approvedViewMode === 'superseded' ? '#ffffff' : 'var(--text-secondary)',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              Superseded Facts & History ({filteredApproved.filter((m) => Boolean(m.superseded_by_memory_id)).length})
            </button>
          </div>

          {/* Bulk Action Bar for Approved/Superseded */}
          {(() => {
            const currentSublist = filteredApproved.filter((m) =>
              approvedViewMode === 'active' ? !m.superseded_by_memory_id : Boolean(m.superseded_by_memory_id)
            );
            if (currentSublist.length === 0) return null;
            const selectedCount = currentSublist.filter((m) => selectedMemoryIds.has(m.id)).length;

            return (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  background: 'var(--surface)',
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius-md)',
                  padding: '10px 16px',
                  marginBottom: 18,
                  boxShadow: 'var(--shadow-xs)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={currentSublist.length > 0 && currentSublist.every((m) => selectedMemoryIds.has(m.id))}
                      onChange={() => handleSelectAllVisible(currentSublist)}
                      style={{ width: 16, height: 16, accentColor: 'var(--primary)', cursor: 'pointer' }}
                    />
                    Select all visible ({currentSublist.length})
                  </label>
                  {selectedCount > 0 && (
                    <span style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 700 }}>
                      ({selectedCount} selected)
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {selectedCount > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleClearSelection}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--text-muted)',
                          fontSize: 12,
                          cursor: 'pointer',
                          padding: '6px 8px',
                        }}
                      >
                        Clear selection
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setBulkConfirmModal({
                            open: true,
                            isAll: false,
                            count: selectedCount,
                            statusFilter: 'approved',
                            tabLabel: `${approvedViewMode === 'active' ? 'active verified' : 'superseded'} facts`,
                          })
                        }
                        style={{
                          background: 'var(--danger-surface)',
                          color: 'var(--danger)',
                          border: '1px solid var(--danger-border)',
                          borderRadius: 'var(--radius-sm)',
                          padding: '6px 14px',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <Icon name="trash" size={14} />
                        Delete Selected ({selectedCount})
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setBulkConfirmModal({
                        open: true,
                        isAll: true,
                        count: currentSublist.length,
                        statusFilter: 'approved',
                        tabLabel: `all ${approvedViewMode === 'active' ? 'active verified' : 'superseded'} facts`,
                      })
                    }
                    className="subtle-danger"
                    style={{ fontSize: 12, cursor: 'pointer', padding: '6px 12px' }}
                  >
                    Delete all {approvedViewMode === 'active' ? 'approved' : 'superseded'}…
                  </button>
                </div>
              </div>
            );
          })()}

          <div className="memory-grid">
            {filteredApproved
              .filter((m) => (approvedViewMode === 'active' ? !m.superseded_by_memory_id : Boolean(m.superseded_by_memory_id)))
              .map((m, i) => (
                <MemoryCard
                  key={m.id}
                  memory={m}
                  name={m.person_name || personName(m.person_id)}
                  tone={['peach', 'lilac', 'mint'][i % 3]}
                  selectable
                  selected={selectedMemoryIds.has(m.id)}
                  onSelectToggle={() => toggleSelectMemory(m.id)}
                  onEdit={handleOpenEdit}
                  onDelete={handleDelete}
                />
              ))}
          </div>

          {!filteredApproved.filter((m) => (approvedViewMode === 'active' ? !m.superseded_by_memory_id : Boolean(m.superseded_by_memory_id))).length && !loading && (
            <div className="quiet-empty" style={{ textAlign: 'center', padding: '40px 24px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)' }}>
              <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>
                {approvedViewMode === 'active' ? 'No active approved memories found.' : 'No superseded memories in historical archive.'}
              </strong>
              <p style={{ margin: '8px auto', maxWidth: 400, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                {approvedViewMode === 'active'
                  ? 'Save a verified memory manually below or approve proposed memories to build your private context shelf.'
                  : 'When newer information replaces an older approved fact, the older fact is safely preserved here for historical provenance.'}
              </p>
            </div>
          )}

          {/* Add Direct Verified Memory */}
          <form className="add-memory-form" onSubmit={handleCreate} style={{ marginTop: 32 }}>
            <div>
              <h3>Save a verified memory</h3>
              <p>
                Manually record a detail you want to remember with absolute certainty.
              </p>
            </div>
            <textarea
              required
              maxLength={500}
              value={claim}
              onChange={(e) => setClaim(e.target.value)}
              placeholder="e.g. Loves cardamom in her masala chai, birthday is November 14th…"
            />
            <div className="form-row">
              <select
                aria-label="Person"
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
              >
                <option value="">Personal note (no person)</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="preference">Preference</option>
                <option value="relationship">Relationship</option>
                <option value="important_event">Important event</option>
                <option value="routine">Routine</option>
                <option value="other">Other</option>
              </select>
              <button type="submit" disabled={busy} className="primary-button">
                {busy ? 'Saving…' : 'Save approved memory'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 4: REJECTED HISTORY */}
      {activeTab === 'rejected' && (
        <div>
          <div style={{ marginBottom: 16 }}>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
              These proposed candidate facts were rejected by you during review. They are never surfaced in conversation context.
            </p>
          </div>

          {/* Bulk Action Bar for Rejected */}
          {rejected.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                background: 'var(--surface)',
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius-md)',
                padding: '10px 16px',
                marginBottom: 18,
                boxShadow: 'var(--shadow-xs)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={rejected.length > 0 && rejected.every((m) => selectedMemoryIds.has(m.id))}
                    onChange={() => handleSelectAllVisible(rejected)}
                    style={{ width: 16, height: 16, accentColor: 'var(--primary)', cursor: 'pointer' }}
                  />
                  Select all visible ({rejected.length})
                </label>
                {selectedMemoryIds.size > 0 && (
                  <span style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 700 }}>
                    ({rejected.filter((m) => selectedMemoryIds.has(m.id)).length} selected)
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {rejected.some((m) => selectedMemoryIds.has(m.id)) && (
                  <>
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-muted)',
                        fontSize: 12,
                        cursor: 'pointer',
                        padding: '6px 8px',
                      }}
                    >
                      Clear selection
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBulkConfirmModal({
                          open: true,
                          isAll: false,
                          count: rejected.filter((m) => selectedMemoryIds.has(m.id)).length,
                          statusFilter: 'rejected',
                          tabLabel: 'rejected history memories',
                        })
                      }
                      style={{
                        background: 'var(--danger-surface)',
                        color: 'var(--danger)',
                        border: '1px solid var(--danger-border)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '6px 14px',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <Icon name="trash" size={14} />
                      Delete Selected ({rejected.filter((m) => selectedMemoryIds.has(m.id)).length})
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setBulkConfirmModal({
                      open: true,
                      isAll: true,
                      count: rejected.length,
                      statusFilter: 'rejected',
                      tabLabel: 'all rejected history',
                    })
                  }
                  className="subtle-danger"
                  style={{ fontSize: 12, cursor: 'pointer', padding: '6px 12px' }}
                >
                  Clear all rejected history…
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gap: 12 }}>
            {rejected.map((m) => (
              <article
                key={m.id}
                style={{
                  background: selectedMemoryIds.has(m.id) ? 'var(--primary-surface)' : 'var(--surface)',
                  border: selectedMemoryIds.has(m.id) ? '2px solid var(--primary)' : '1px solid var(--line)',
                  borderRadius: 'var(--radius-md)',
                  padding: '14px 18px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                  boxShadow: 'var(--shadow-xs)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <input
                    type="checkbox"
                    checked={selectedMemoryIds.has(m.id)}
                    onChange={() => toggleSelectMemory(m.id)}
                    style={{ cursor: 'pointer', width: 16, height: 16, accentColor: 'var(--primary)' }}
                    title="Select for bulk action"
                  />
                  <div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>
                      {personName(m.person_id)} · {m.category}
                    </div>
                    <strong style={{ fontSize: 13, color: 'var(--text-secondary)', textDecoration: 'line-through' }}>
                      {m.claim}
                    </strong>
                    {m.evidence_quote && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, fontStyle: 'italic' }}>
                        Evidence: &ldquo;{m.evidence_quote}&rdquo;
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <button
                    type="button"
                    className="outline-button"
                    style={{ fontSize: 12, padding: '5px 12px' }}
                    onClick={() => void handleChangeStatus(m, 'approved')}
                  >
                    Restore & approve
                  </button>
                  <button
                    type="button"
                    className="subtle-danger"
                    style={{ cursor: 'pointer', fontSize: 12, padding: '5px 10px' }}
                    onClick={() => void handleDelete(m)}
                  >
                    Delete permanently
                  </button>
                </div>
              </article>
            ))}

            {!rejected.length && (
              <div className="quiet-empty" style={{ fontSize: 13, color: 'var(--text-muted)', padding: 24, textAlign: 'center' }}>
                No rejected memories in history.
              </div>
            )}
          </div>
        </div>
      )}

      {/* CONFIRM REPLACE MODAL */}
      {confirmReplaceModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal" style={{ maxWidth: 520 }}>
            <button
              type="button"
              className="modal-close"
              onClick={() => setConfirmReplaceModal(null)}
              aria-label="Close dialog"
            >
              ×
            </button>
            <div className="modal-mark">
              <Icon name="spark" size={20} />
            </div>
            <h2>Confirm Fact Replacement</h2>
            <p className="modal-description">
              You are about to replace an existing approved fact with newer information:
            </p>

            <div style={{ background: 'var(--danger-surface)', border: '1px solid var(--danger-border)', borderRadius: 'var(--radius-sm)', padding: 12, margin: '14px 0' }}>
              <div style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Older Fact to Supersede:
              </div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginTop: 4 }}>
                &ldquo;{confirmReplaceModal.conflictItem.existing_claim}&rdquo;
              </div>
            </div>

            <div style={{ background: 'var(--success-surface)', border: '1px solid var(--success-border)', borderRadius: 'var(--radius-sm)', padding: 12, margin: '14px 0' }}>
              <div style={{ fontSize: 11, color: 'var(--success)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                New Replacement Fact:
              </div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginTop: 4 }}>
                &ldquo;{confirmReplaceModal.proposedMemory.claim}&rdquo;
              </div>
            </div>

            <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '14px 0' }}>
              <strong>Privacy & Provenance Guarantee:</strong> The older fact will <em>not</em> be deleted. It will remain preserved in the person&apos;s historical memory archive, but will no longer be retrieved during live face recognition.
            </p>

            <div className="modal-actions" style={{ marginTop: 20 }}>
              <button
                type="button"
                className="text-button"
                onClick={() => setConfirmReplaceModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={Boolean(resolvingId)}
                onClick={() => {
                  const assigned = reviewPersonAssignments[confirmReplaceModal.proposedMemory.id] || confirmReplaceModal.proposedMemory.person_id;
                  void handleResolveConflict(
                    confirmReplaceModal.proposedMemory.id,
                    'replace_existing',
                    confirmReplaceModal.conflictItem.existing_memory_id,
                    assigned,
                  );
                }}
              >
                {resolvingId ? 'Replacing…' : 'Confirm & Supersede Fact'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT MODAL */}
      {editingMemory && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal" style={{ maxWidth: 520 }}>
            <button
              type="button"
              className="modal-close"
              onClick={() => setEditingMemory(null)}
              aria-label="Close dialog"
            >
              ×
            </button>
            <div className="modal-mark">
              <Icon name="memory" size={20} />
            </div>
            <h2>Edit Fact</h2>
            <p className="modal-description">
              Refine the statement before approving it into your persistent memory shelf.
            </p>

            <form onSubmit={handleSaveEdit}>
              <label htmlFor="edit-fact-claim">
                Fact statement:
                <textarea
                  id="edit-fact-claim"
                  required
                  value={editClaim}
                  onChange={(e) => setEditClaim(e.target.value)}
                  style={{ width: '100%', minHeight: 90, marginTop: 6 }}
                />
              </label>

              <label htmlFor="edit-fact-category" style={{ marginTop: 14 }}>
                Category:
                <select
                  id="edit-fact-category"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  style={{ width: '100%', marginTop: 6 }}
                >
                  <option value="preference">Preference</option>
                  <option value="relationship">Relationship</option>
                  <option value="important_event">Important event</option>
                  <option value="routine">Routine</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label htmlFor="edit-fact-person" style={{ marginTop: 14 }}>
                Associated Person:
                <select
                  id="edit-fact-person"
                  value={editPersonId}
                  onChange={(e) => setEditPersonId(e.target.value)}
                  style={{ width: '100%', marginTop: 6 }}
                >
                  <option value="">Personal note (no person)</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.display_name}
                    </option>
                  ))}
                </select>
              </label>

              {editingMemory.evidence_quote && (
                <div style={{ marginTop: 14, fontSize: 12, color: 'var(--text-secondary)', background: 'var(--canvas)', padding: 12, borderRadius: 'var(--radius-sm)', borderLeft: '3px solid var(--primary)' }}>
                  <b style={{ color: 'var(--text-primary)' }}>Source Evidence Quote:</b>
                  <div style={{ fontStyle: 'italic', marginTop: 4 }}>
                    &ldquo;{editingMemory.evidence_quote}&rdquo;
                  </div>
                </div>
              )}

              <div className="modal-actions" style={{ marginTop: 22 }}>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setEditingMemory(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={savingEdit}
                >
                  {savingEdit ? 'Saving…' : 'Save & Approve Fact'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BULK DELETE CONFIRMATION MODAL */}
      {bulkConfirmModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal" style={{ maxWidth: 500 }}>
            <button
              type="button"
              className="modal-close"
              onClick={() => {
                setBulkConfirmModal(null);
                setConfirmText('');
              }}
              aria-label="Close dialog"
            >
              ×
            </button>
            <div className="modal-mark" style={{ background: 'var(--danger-surface)', color: 'var(--danger)' }}>
              <Icon name="memory" size={20} />
            </div>
            <h2>Confirm {bulkConfirmModal.isAll ? 'All Memories' : 'Bulk'} Deletion</h2>
            <p className="modal-description">
              You are about to permanently delete{' '}
              <strong>
                {bulkConfirmModal.count} {bulkConfirmModal.tabLabel}
              </strong>
              .
            </p>

            <div
              style={{
                background: 'var(--danger-surface)',
                border: '1px solid var(--danger-border)',
                borderRadius: 'var(--radius-md)',
                padding: 14,
                margin: '16px 0',
                fontSize: 12,
                color: 'var(--text-primary)',
              }}
            >
              <strong style={{ color: 'var(--danger)', display: 'block', marginBottom: 6 }}>
                Deletion & Integrity Policy:
              </strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18, lineHeight: 1.55 }}>
                <li>Permanently removes the selected memory facts from your private shelf.</li>
                <li>Cleans up any dangling supersession links on remaining facts safely.</li>
                <li>Deleted memories will no longer be surfaced in live context reminders.</li>
                <li>This action cannot be undone.</li>
              </ul>
            </div>

            {bulkConfirmModal.isAll && (
              <div style={{ margin: '16px 0' }}>
                <label htmlFor="confirm-delete-all-input" style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'block', marginBottom: 6 }}>
                  Type <strong>DELETE</strong> below to confirm deleting all:
                </label>
                <input
                  id="confirm-delete-all-input"
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  style={{ width: '100%', padding: '8px 12px', fontSize: 13, border: '1px solid var(--line)', borderRadius: 'var(--radius-sm)' }}
                />
              </div>
            )}

            <div className="modal-actions" style={{ marginTop: 22 }}>
              <button
                type="button"
                className="text-button"
                disabled={busyDeleting}
                onClick={() => {
                  setBulkConfirmModal(null);
                  setConfirmText('');
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                style={{ background: 'var(--danger)' }}
                disabled={busyDeleting || (bulkConfirmModal.isAll && confirmText.trim() !== 'DELETE')}
                onClick={handleExecuteBulkDelete}
              >
                {busyDeleting
                  ? 'Deleting…'
                  : bulkConfirmModal.isAll
                  ? 'Yes, delete all memories'
                  : `Delete ${bulkConfirmModal.count} memory(s)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </AuthGate>
  );
}
