import { useEffect, useState } from 'react';
import {
  Badge, Breadcrumb, Button, Card, Alert, Form,
  Col, Row, Spinner, Tab, Table, Tabs, Modal,
} from 'react-bootstrap';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  useRequisitions, useSuppliers, useApproveRequisition,
  useHRApproveRequisition, useDirectorApproveRequisition,
  useRevokeRequisitionApproval,
  useAssignRequisition, useUpdateRequisitionProgress,
  useCompleteRequisition,
  useCreatePurchaseOrder, useAccountability,
  useRequisitionDashboard,
} from '../../hooks/useRequisitions';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { requisitionsApi } from '../../lib/requisitions.api';
import type { UserRole } from '@security360/shared';
import RoleGuard from '../../components/RoleGuard';
import RequisitionFormModal from '../../components/requisitions/RequisitionFormModal';
import ApprovalModal from '../../components/requisitions/ApprovalModal';
import PurchaseOrderModal from '../../components/requisitions/PurchaseOrderModal';
import SupplierFormModal from '../../components/requisitions/SupplierFormModal';
import AccountabilityTable from '../../components/requisitions/AccountabilityTable';
import AccountabilityFormModal from '../../components/requisitions/AccountabilityFormModal';
import FundDispatchSection from '../../components/requisitions/FundDispatchSection';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import RequisitionFilterPanel, {
  EMPTY_REQUISITION_FILTERS, requisitionFiltersQuery, type RequisitionFilters,
} from '../../components/requisitions/RequisitionFilterPanel';
import { useStaffUsers } from '../../hooks/useUsers';
import { ROLES, canEditRequisition } from '@security360/shared';
import type { RequisitionResponse } from '@security360/shared';
import StatCard from '../dashboard/StatCard';

const NAVY = '#1B3A6B';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function statusBadge(status: string) {
  const map: Record<string, { bg: string; text?: string }> = {
    PENDING:     { bg: 'warning', text: 'dark' },
    SUBMITTED:   { bg: 'warning', text: 'dark' },
    APPROVED:    { bg: 'success' },
    ASSIGNED:    { bg: 'info', text: 'dark' },
    IN_PROGRESS: { bg: 'primary' },
    COMPLETED:   { bg: 'success' },
    REJECTED:    { bg: 'danger' },
    CANCELLED:   { bg: 'secondary' },
  };
  const cfg = map[status] ?? { bg: 'secondary' };
  return <Badge bg={cfg.bg} text={cfg.text as any}>{status.replace('_', ' ')}</Badge>;
}

/**
 * Approval status with the money side underneath it — the two track separately,
 * so an APPROVED requisition can still be half paid out.
 */
function StatusCell({ req }: { req: RequisitionResponse }) {
  return (
    <td>
      <div>{statusBadge(req.status)}</div>
      {req.dispatchStatus !== 'PENDING' && (
        <div className="mt-1">
          <Badge
            bg={req.dispatchStatus === 'FULLY_DISPATCHED' ? 'success' : 'warning'}
            text={req.dispatchStatus === 'PARTIAL' ? 'dark' : undefined}
            style={{ fontSize: '0.65rem' }}
          >
             {req.dispatchStatus.replace(/_/g, ' ')}
          </Badge>
        </div>
      )}
      {req.totalDispatched > 0 && (
        <div style={{ fontSize: '0.68rem', color: '#6c757d', marginTop: '2px' }}>
          UGX {req.totalDispatched.toLocaleString()} sent
        </div>
      )}
    </td>
  );
}

/** Why a requisition can no longer be changed, in the requester's terms. */
function lockReason(req: RequisitionResponse): string {
  if (req.hrApproved.at) return 'HR approved';
  const map: Record<string, string> = {
    APPROVED:    'Director approved',
    ASSIGNED:    'Assigned',
    IN_PROGRESS: 'In progress',
    REJECTED:    'Rejected',
    CANCELLED:   'Cancelled',
  };
  return map[req.status] ?? req.status.replace(/_/g, ' ');
}

// ── Category badges helper ────────────────────────────────────────────────────

function CategoryBadges({ items }: { items: RequisitionResponse['categoryItems'] }) {
  return (
    <div className="d-flex flex-wrap gap-1 mt-1">
      {items.map((item) => (
        <Badge key={item.id} bg="light" text="dark" style={{ fontSize: '0.65rem', border: '1px solid #dee2e6' }}>
          {item.category}: {item.quantity}{item.unit ? ` ${item.unit}` : ''}
        </Badge>
      ))}
    </div>
  );
}

// ── Detail Modal ──────────────────────────────────────────────────────────────

function RequisitionDetailModal({ req, onClose }: { req: RequisitionResponse; onClose: () => void }) {
  const { user } = useAuth();
  const { data: accountability, refetch: refetchAccountability } = useAccountability(req.id);
  const [showAccountabilityForm, setShowAccountabilityForm] = useState(false);
  const [printing, setPrinting] = useState(false);

  async function handlePrint() {
    setPrinting(true);
    try {
      await requisitionsApi.openDetailPdf(req.id);
    } finally {
      setPrinting(false);
    }
  }

  // Accountability applies once the money has been released.
  const fundsReleased = ['APPROVED', 'ASSIGNED', 'IN_PROGRESS'].includes(req.status);
  const closed = accountability?.status === 'DIRECTOR_APPROVED';

  return (
    <Modal show onHide={onClose} size="lg">
      <Modal.Header closeButton>
        <Modal.Title className="fs-6 fw-semibold">Requisition Detail</Modal.Title>
      </Modal.Header>
      <Modal.Body className="small">
        <Row className="g-3">
          <Col md={4}><strong>Date:</strong><div>{formatDate(req.date)}</div></Col>
          <Col md={4}><strong>Status:</strong><div className="mt-1">{statusBadge(req.status)}</div></Col>
          <Col md={4}><strong>Amount:</strong><div>UGX {req.amount.toLocaleString()}</div></Col>

          <Col md={12}>
            <strong>Particulars:</strong>
            <div className="mt-1">{req.particulars}</div>
          </Col>

          {req.categoryItems.length > 0 && (
            <Col md={12}>
              <strong>Category Breakdown:</strong>
              <Table size="sm" bordered className="mt-1 mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Category</th>
                    <th style={{ width: 100 }} className="text-center">Quantity</th>
                    <th style={{ width: 120 }} className="text-center">Unit</th>
                  </tr>
                </thead>
                <tbody>
                  {req.categoryItems.map((item) => (
                    <tr key={item.id}>
                      <td>{item.category}</td>
                      <td className="text-center">{item.quantity}</td>
                      <td className="text-center">{item.unit ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Col>
          )}

          <Col md={6}><strong>Requested By:</strong><div>{req.requestedBy.name}</div></Col>
          <Col md={6}><strong>Assigned To:</strong><div>{req.assignedTo?.name ?? '—'}</div></Col>

          <Col md={6}>
            <strong>HR Approval:</strong>
            <div>{req.hrApproved.at ? ` ${req.hrApproved.by?.name ?? ''} on ${formatDate(req.hrApproved.at)}` : 'Pending'}</div>
          </Col>
          <Col md={6}>
            <strong>Director Approval:</strong>
            <div>{req.directorApproved.at ? ` ${req.directorApproved.by?.name ?? ''} on ${formatDate(req.directorApproved.at)}` : 'Pending'}</div>
          </Col>

          {req.progress && (
            <Col md={12}><strong>Progress:</strong><div>{req.progress}</div></Col>
          )}
          {req.remarks && (
            <Col md={12}><strong>Remarks:</strong><div>{req.remarks}</div></Col>
          )}
          {(req.accountName || req.accountDetails || req.bankName) && (
            <>
              <Col md={4}><strong>Account Name:</strong><div>{req.accountName ?? '—'}</div></Col>
              <Col md={4}><strong>Account Details:</strong><div>{req.accountDetails ?? '—'}</div></Col>
              <Col md={4}><strong>Bank:</strong><div>{req.bankName ?? '—'}</div></Col>
            </>
          )}
          {req.rejectionReason && (
            <Col md={12}>
              <Alert variant="danger" className="mb-0 py-2">
                <strong>Rejection reason:</strong> {req.rejectionReason}
              </Alert>
            </Col>
          )}

          {/* ── Fund dispatch ─────────────────────────────────────────────── */}
          <Col md={12}>
            <hr className="my-2" />
            <FundDispatchSection requisition={req} userRole={user?.role as UserRole | undefined} />
          </Col>

          {/* ── Accountability ─────────────────────────────────────────────── */}
          <Col md={12}>
            <hr className="my-2" />
            <div className="d-flex align-items-center justify-content-between mb-2">
              <strong>Accountability</strong>
              {fundsReleased && !closed && (
                <Button size="sm" variant="outline-primary" onClick={() => setShowAccountabilityForm(true)}>
                  {accountability ? 'Revise breakdown' : '+ Submit accountability'}
                </Button>
              )}
            </div>

            {!accountability ? (
              <div style={{
                border: '2px dashed #ced4da', borderRadius: '0.5rem',
                padding: '18px', textAlign: 'center', color: '#6c757d', fontSize: '0.82rem',
              }}>
                {fundsReleased
                  ? 'Nothing accounted for yet. Record what the money was actually spent on.'
                  : 'Accountability applies once the requisition is approved and funds released.'}
              </div>
            ) : (
              <AccountabilityTable
                accountability={accountability}
                requisitionId={req.id}
                userRole={user?.role as UserRole | undefined}
                onUpdated={() => refetchAccountability()}
              />
            )}
          </Col>
        </Row>
      </Modal.Body>
      <Modal.Footer>
        <Button
          variant="outline-primary"
          onClick={handlePrint}
          disabled={printing}
        >
          {printing ? 'Preparing…' : ' Print PDF'}
        </Button>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </Modal.Footer>

      {showAccountabilityForm && (
        <AccountabilityFormModal
          requisitionId={req.id}
          requisitionAmount={req.amount}
          existing={accountability}
          onClose={() => setShowAccountabilityForm(false)}
          onSuccess={() => refetchAccountability()}
        />
      )}
    </Modal>
  );
}

// ── Assign Modal ──────────────────────────────────────────────────────────────

function AssignModal({ requisition, onClose }: { requisition: RequisitionResponse; onClose: () => void }) {
  const [userId, setUserId] = useState('');
  const assign = useAssignRequisition();
  const { data: staffUsers = [], isLoading: staffLoading } = useStaffUsers();

  const staffOptions = staffUsers.map((u) => ({
    value:    u.id,
    label:    u.name,
    sublabel: u.role.replace(/_/g, ' '),
  }));
  const selected = staffUsers.find((u) => u.id === userId);

  async function handleAssign() {
    if (!userId.trim()) return;
    try {
      await assign.mutateAsync({ id: requisition.id, data: { assignedToId: userId.trim() } });
      onClose();
    } catch { /* mutation handles error display */ }
  }

  return (
    <Modal show onHide={onClose}>
      <Modal.Header closeButton><Modal.Title>Assign Requisition</Modal.Title></Modal.Header>
      <Modal.Body>
        <Form.Group>
          <Form.Label className="fw-bold small">Assign To <span className="text-danger">*</span></Form.Label>
          <SearchableSelect
            options={staffOptions}
            value={userId}
            onChange={setUserId}
            placeholder="— Search and select staff member —"
            searchPlaceholder="Type name or role…"
            isLoading={staffLoading}
          />
          <Form.Text className="text-muted">
            Select the staff member who will be responsible for this requisition.
          </Form.Text>

          {selected && (
            <div style={{
              background: '#D0EDE9', borderRadius: '0.375rem', padding: '8px 12px',
              marginTop: '6px', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '8px',
            }}>
              <span style={{ fontSize: '1.1rem' }}></span>
              <div>
                <div style={{ fontWeight: 600, color: '#1B3A6B' }}>{selected.name}</div>
                <div style={{ fontSize: '0.75rem', color: '#6c757d' }}>
                  {selected.role.replace(/_/g, ' ')}
                  {selected.systemId && (
                    <span style={{ fontFamily: 'monospace', marginLeft: '6px' }}>· {selected.systemId}</span>
                  )}
                </div>
              </div>
            </div>
          )}
        </Form.Group>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button style={{ background: NAVY, borderColor: NAVY }} onClick={handleAssign} disabled={assign.isPending || !userId.trim()}>
          {assign.isPending ? 'Assigning…' : 'Assign'}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

// ── Progress Modal ────────────────────────────────────────────────────────────

function ProgressModal({ requisition, onClose }: { requisition: RequisitionResponse; onClose: () => void }) {
  const [note, setNote] = useState(requisition.progress ?? '');
  const update = useUpdateRequisitionProgress();

  async function handleSave() {
    if (!note.trim()) return;
    try {
      await update.mutateAsync({ id: requisition.id, data: { progress: note.trim() } });
      onClose();
    } catch { /* mutation handles error display */ }
  }

  return (
    <Modal show onHide={onClose}>
      <Modal.Header closeButton><Modal.Title>Update Progress</Modal.Title></Modal.Header>
      <Modal.Body>
        <Form.Group>
          <Form.Label>Progress Note</Form.Label>
          <Form.Control
            as="textarea" rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Describe current status / progress…"
          />
        </Form.Group>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button style={{ background: NAVY, borderColor: NAVY }} onClick={handleSave} disabled={update.isPending || !note.trim()}>
          {update.isPending ? 'Saving…' : 'Save Progress'}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

// ── Complete Modal ────────────────────────────────────────────────────────────

/**
 * Close out a requisition whose work is done (ASSIGNED / IN_PROGRESS →
 * COMPLETED). This is the step that was missing — live rows sat in ASSIGNED
 * with no way to finish them from the UI.
 */
function CompleteModal({ requisition, onClose }: { requisition: RequisitionResponse; onClose: () => void }) {
  const complete = useCompleteRequisition();
  const { showToast } = useToast();

  async function handleComplete() {
    try {
      await complete.mutateAsync(requisition.id);
      showToast('Requisition completed', 'success');
      onClose();
    } catch {
      showToast('Could not complete the requisition', 'danger');
    }
  }

  return (
    <Modal show onHide={onClose}>
      <Modal.Header closeButton><Modal.Title>Complete Requisition</Modal.Title></Modal.Header>
      <Modal.Body>
        <Alert variant="info" className="small">
          Mark this requisition as <strong>COMPLETED</strong>. The work is done and the money
          has been spent — it will count as money out on the dashboard and reports.
          <div className="mt-1">
            <strong>{requisition.particulars}</strong> — UGX {requisition.amount.toLocaleString()}
          </div>
        </Alert>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose} disabled={complete.isPending}>Cancel</Button>
        <Button variant="success" onClick={handleComplete} disabled={complete.isPending}>
          {complete.isPending ? 'Completing…' : ' Complete'}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

// ── Revoke Approval Modal ─────────────────────────────────────────────────────

/**
 * Pull an approval back off a requisition that is APPROVED but has had no money
 * dispatched. Offered only inside that window (the caller hides it otherwise);
 * the server re-checks the same rule, so a stale row just gets a clear refusal.
 */
function RevokeApprovalModal({ requisition, onClose }: { requisition: RequisitionResponse; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const revoke = useRevokeRequisitionApproval();
  const { showToast } = useToast();

  async function handleRevoke() {
    try {
      await revoke.mutateAsync({ id: requisition.id, reason: reason.trim() || undefined });
      showToast('Approval revoked — the requisition is back to Pending', 'success');
      onClose();
    } catch {
      showToast('Could not revoke the approval', 'danger');
    }
  }

  return (
    <Modal show onHide={onClose}>
      <Modal.Header closeButton><Modal.Title>Revoke Approval</Modal.Title></Modal.Header>
      <Modal.Body>
        <Alert variant="warning" className="small">
          This revokes both the <strong>HR</strong> and <strong>Director</strong> approvals,
          returning the requisition to <strong>PENDING</strong> for the requester to amend and
          resubmit. It is offered only because no funds have been dispatched against it yet.
          <div className="mt-1">
            <strong>{requisition.particulars}</strong> — UGX {requisition.amount.toLocaleString()}
          </div>
        </Alert>
        <Form.Group className="mt-3">
          <Form.Label>Reason <span className="text-muted small">(optional)</span></Form.Label>
          <Form.Control
            as="textarea" rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why is this approval being revoked?"
          />
        </Form.Group>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose} disabled={revoke.isPending}>Cancel</Button>
        <Button variant="danger" onClick={handleRevoke} disabled={revoke.isPending}>
          {revoke.isPending ? 'Revoking…' : 'Revoke Approval'}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

// ── My Requisitions Tab ───────────────────────────────────────────────────────

function MyRequisitionsTab() {
  const [showCreate, setShowCreate] = useState(false);
  const [editReq, setEditReq]       = useState<RequisitionResponse | null>(null);
  const [detailReq, setDetailReq]   = useState<RequisitionResponse | null>(null);
  const [filters, setFilters]       = useState<RequisitionFilters>(EMPTY_REQUISITION_FILTERS);
  const { user }                    = useAuth();
  // The list endpoint only shows other people's requisitions to admin roles; a
  // requester filter for everyone else could only ever match themselves, so the
  // picker is dropped where it would be dead weight.
  const showRequester = [ROLES.DIRECTOR, ROLES.MD, ROLES.ASSISTANT_MANAGER, ROLES.ADMINISTRATOR]
    .includes(user?.role as any);
  const { data, isLoading }         = useRequisitions(requisitionFiltersQuery(filters));
  const reqs = data?.data ?? [];
  const [printing, setPrinting]     = useState(false);

  async function handlePrintList() {
    setPrinting(true);
    try {
      await requisitionsApi.downloadListPdf(requisitionFiltersQuery(filters));
    } finally {
      setPrinting(false);
    }
  }

  // Mirrors the API's ownership rule, so the button never appears where the
  // request would come back 403. Approvers see rows raised by other people
  // here because the list endpoint does not scope admin roles to their own.
  const mayEdit = (r: RequisitionResponse) =>
    canEditRequisition(r.status, r.hrApproved.at) &&
    (r.requestedBy.id === user?.id ||
      [ROLES.DIRECTOR, ROLES.MD, ROLES.ASSISTANT_MANAGER].includes(user?.role as any));

  return (
    <>
      <div className="d-flex align-items-center justify-content-between mb-3">
        <span className="fw-semibold">My Requisitions</span>
        <div className="d-flex align-items-center gap-2">
          <Button
            size="sm" variant="outline-primary" onClick={handlePrintList} disabled={printing}
            title="Print the list under the current filters"
          >
            {printing ? 'Preparing…' : ' Print'}
          </Button>
          <Button size="sm" style={{ background: NAVY, borderColor: NAVY }} onClick={() => setShowCreate(true)}>
            + New Requisition
          </Button>
        </div>
      </div>

      <RequisitionFilterPanel value={filters} onChange={setFilters} showRequester={showRequester} />

      {isLoading ? (
        <div className="text-center py-4"><Spinner animation="border" size="sm" /></div>
      ) : (
        <Table striped responsive className="small">
          <thead className="table-light">
            <tr>
              <th>Date</th>
              <th>Particulars</th>
              <th className="text-end">Requisition Amount</th>
              <th>HR Approves</th>
              <th>Director Approves</th>
              <th>Assigned To</th>
              <th>Progress</th>
              <th>Remarks</th>
              <th>Account Details</th>
              <th>Account Name</th>
              <th>Bank Name</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {reqs.length === 0 ? (
              <tr><td colSpan={13} className="text-center text-muted py-4">No requisitions yet</td></tr>
            ) : reqs.map((r) => (
              <tr
                key={r.id}
                style={{ cursor: 'pointer' }}
                onClick={() => setDetailReq(r)}
              >
                <td style={{ whiteSpace: 'nowrap' }}>{formatDate(r.date)}</td>
                <td style={{ maxWidth: 180 }}>
                  <div className="text-truncate">{r.particulars}</div>
                  <CategoryBadges items={r.categoryItems} />
                </td>
                <td className="text-end" style={{ whiteSpace: 'nowrap' }}>UGX {r.amount.toLocaleString()}</td>
                <td>
                  {r.hrApproved.at
                    ? <Badge bg="success"> {formatDate(r.hrApproved.at)}</Badge>
                    : <Badge bg="warning" text="dark">Pending</Badge>
                  }
                </td>
                <td>
                  {r.directorApproved.at
                    ? <Badge bg="success"> {formatDate(r.directorApproved.at)}</Badge>
                    : <Badge bg="warning" text="dark">Pending</Badge>
                  }
                </td>
                <td>
                  {r.assignedTo ? (
                    <div>
                      <div style={{ fontSize: '0.83rem', fontWeight: 500 }}>{r.assignedTo.name}</div>
                      <div style={{ fontSize: '0.7rem', color: '#6c757d' }}>{r.assignedTo.role.replace(/_/g, ' ')}</div>
                    </div>
                  ) : (
                    <span className="text-muted small">Not assigned</span>
                  )}
                </td>
                <td className="text-truncate" style={{ maxWidth: 120 }}>{r.progress ?? '—'}</td>
                <td className="text-truncate" style={{ maxWidth: 120 }}>{r.remarks ?? '—'}</td>
                <td className="text-truncate" style={{ maxWidth: 120 }}>{r.accountDetails ?? '—'}</td>
                <td>{r.accountName ?? '—'}</td>
                <td>{r.bankName ?? '—'}</td>
                <StatusCell req={r} />
                <td onClick={(e) => e.stopPropagation()} style={{ cursor: 'default' }}>
                  <div className="d-flex align-items-center gap-2">
                    {mayEdit(r) ? (
                      <Button
                        size="sm"
                        variant="outline-primary"
                        style={{ fontSize: '0.75rem', padding: '3px 10px', whiteSpace: 'nowrap' }}
                        onClick={() => setEditReq(r)}
                      >
                         Edit
                      </Button>
                    ) : (
                      <span
                        title="Only requisitions still awaiting HR approval can be edited"
                        style={{
                          fontSize: '0.72rem', color: '#6c757d',
                          display: 'flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap',
                        }}
                      >
                         {lockReason(r)}
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant="outline-secondary"
                      style={{ fontSize: '0.75rem', padding: '3px 10px' }}
                      onClick={() => setDetailReq(r)}
                    >
                      View
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {showCreate && <RequisitionFormModal onClose={() => setShowCreate(false)} />}
      {editReq && <RequisitionFormModal requisition={editReq} onClose={() => setEditReq(null)} />}
      {detailReq && <RequisitionDetailModal req={detailReq} onClose={() => setDetailReq(null)} />}
    </>
  );
}

// ── Manage Tab (Director / Admin) ─────────────────────────────────────────────

function ManageTab(
  { filters, onFiltersChange }: { filters: RequisitionFilters; onFiltersChange: (f: RequisitionFilters) => void },
) {
  const [rejectReq, setRejectReq]     = useState<RequisitionResponse | null>(null);
  const [assignReq, setAssignReq]     = useState<RequisitionResponse | null>(null);
  const [progressReq, setProgressReq] = useState<RequisitionResponse | null>(null);
  const [completeReq, setCompleteReq] = useState<RequisitionResponse | null>(null);
  const [poReq, setPoReq]             = useState<RequisitionResponse | null>(null);
  const [detailReq, setDetailReq]     = useState<RequisitionResponse | null>(null);
  const [revokeReq, setRevokeReq]     = useState<RequisitionResponse | null>(null);
  const setFilters                    = onFiltersChange;
  const [printing, setPrinting]       = useState(false);

  const { data, isLoading } = useRequisitions(requisitionFiltersQuery(filters));
  const { user }            = useAuth();
  const hrApprove           = useHRApproveRequisition();
  const dirApprove          = useDirectorApproveRequisition();
  const reqs = data?.data ?? [];

  const isDirector = user?.role === ROLES.DIRECTOR || user?.role === ROLES.MD;
  const isAdmin    = [ROLES.DIRECTOR, ROLES.MD, ROLES.ASSISTANT_MANAGER, ROLES.ADMINISTRATOR].includes(user?.role as any);
  // Reversing an approval is held to the roles that can grant it (see PATCH
  // /:id/revoke-approval), so the button never shows where the call would 403.
  const isApprover = [ROLES.DIRECTOR, ROLES.MD, ROLES.ASSISTANT_MANAGER].includes(user?.role as any);
  // The narrow window the server enforces: approved, and nothing paid out yet.
  const mayRevoke  = (r: RequisitionResponse) =>
    isApprover && r.status === 'APPROVED' && r.totalDispatched === 0;

  const pendingCount = reqs.filter((r) => ['PENDING', 'SUBMITTED'].includes(r.status)).length;

  async function handlePrintList() {
    setPrinting(true);
    try {
      await requisitionsApi.downloadListPdf(requisitionFiltersQuery(filters));
    } finally {
      setPrinting(false);
    }
  }

  return (
    <>
      <div className="d-flex align-items-center justify-content-between mb-3">
        <span className="fw-semibold">Manage Requisitions</span>
        <Button
          size="sm" variant="outline-primary" onClick={handlePrintList} disabled={printing}
          title="Print the list under the current filters"
        >
          {printing ? 'Preparing…' : ' Print'}
        </Button>
      </div>

      {pendingCount > 0 && (
        <Alert variant="warning" className="small py-2">
          {pendingCount} requisition(s) awaiting approval
        </Alert>
      )}

      {/* KPI tiles ? clickable, filter the list below */}
      <Row className="g-2 mb-3">
        {[
          { label: 'Total Requested', value: reqs.length, money: reqs.reduce((s: number, r: any) => s + (r.amount ?? 0), 0), color: '#1B3A6B', filter: '' },
          { label: 'Pending', value: reqs.filter((r: any) => ['PENDING','SUBMITTED'].includes(r.status)).length, money: reqs.filter((r: any) => ['PENDING','SUBMITTED'].includes(r.status)).reduce((s: number, r: any) => s + (r.amount ?? 0), 0), color: '#B7770E', filter: 'PENDING,SUBMITTED' },
          { label: 'Approved', value: reqs.filter((r: any) => ['APPROVED','ASSIGNED','IN_PROGRESS','COMPLETED'].includes(r.status)).length, money: reqs.filter((r: any) => ['APPROVED','ASSIGNED','IN_PROGRESS','COMPLETED'].includes(r.status)).reduce((s: number, r: any) => s + (r.amount ?? 0), 0), color: '#1E8449', filter: 'APPROVED,ASSIGNED,IN_PROGRESS,COMPLETED' },
          { label: 'Completed', value: reqs.filter((r: any) => r.status === 'COMPLETED').length, money: reqs.filter((r: any) => r.status === 'COMPLETED').reduce((s: number, r: any) => s + (r.amount ?? 0), 0), color: '#0F7B6C', filter: 'COMPLETED' },
          { label: 'Not MD-Approved', value: reqs.filter((r: any) => !r.directorApproved?.at && !['REJECTED','CANCELLED'].includes(r.status)).length, money: reqs.filter((r: any) => !r.directorApproved?.at && !['REJECTED','CANCELLED'].includes(r.status)).reduce((s: number, r: any) => s + (r.amount ?? 0), 0), color: '#C0392B', filter: 'PENDING,SUBMITTED,APPROVED' },
        ].map((k) => (
          <Col xs={6} md={2} key={k.label}>
            <Card
              className="border-0 shadow-sm text-center"
              style={{ cursor: 'pointer', outline: filters.status === k.filter && k.filter ? '2px solid #1B3A6B' : '2px solid transparent' }}
              onClick={() => setFilters({ ...filters, status: k.filter })}
              title="Click to filter"
            >
              <Card.Body className="py-2">
                <div className="text-muted" style={{ fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '.05em' }}>{k.label}</div>
                <div className="fw-bold" style={{ color: k.color, fontSize: '1.2rem' }}>{k.value}</div>
                <div className="text-muted" style={{ fontSize: '0.7rem' }}>UGX {k.money.toLocaleString()}</div>
              </Card.Body>
            </Card>
          </Col>
        ))}
      </Row>

      <RequisitionFilterPanel value={filters} onChange={setFilters} />

      {isLoading ? (
        <div className="text-center py-4"><Spinner animation="border" size="sm" /></div>
      ) : (
        <Table striped responsive className="small">
          <thead className="table-light">
            <tr>
              <th>Date</th>
              <th>Particulars</th>
              <th className="text-end">Amount</th>
              <th>Requested By</th>
              <th>HR Approves</th>
              <th>Director Approves</th>
              <th>Assigned To</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {reqs.length === 0 ? (
              <tr><td colSpan={9} className="text-center text-muted py-4">No requisitions</td></tr>
            ) : reqs.map((r) => (
              <tr key={r.id}>
                <td
                  style={{ whiteSpace: 'nowrap', cursor: 'pointer' }}
                  onClick={() => setDetailReq(r)}
                >
                  {formatDate(r.date)}
                </td>
                <td style={{ maxWidth: 160, cursor: 'pointer' }} onClick={() => setDetailReq(r)}>
                  <div className="text-truncate">{r.particulars}</div>
                  <CategoryBadges items={r.categoryItems} />
                </td>
                <td className="text-end">UGX {r.amount.toLocaleString()}</td>
                <td>{r.requestedBy.name}</td>
                <td>
                  {r.hrApproved.at
                    ? <Badge bg="success"> {r.hrApproved.by?.name ?? ''}</Badge>
                    : <Badge bg="warning" text="dark">Pending</Badge>
                  }
                </td>
                <td>
                  {r.directorApproved.at
                    ? <Badge bg="success"> {r.directorApproved.by?.name ?? ''}</Badge>
                    : <Badge bg="warning" text="dark">Pending</Badge>
                  }
                </td>
                <td>
                  {r.assignedTo ? (
                    <div>
                      <div style={{ fontSize: '0.83rem', fontWeight: 500 }}>{r.assignedTo.name}</div>
                      <div style={{ fontSize: '0.7rem', color: '#6c757d' }}>{r.assignedTo.role.replace(/_/g, ' ')}</div>
                    </div>
                  ) : (
                    <span className="text-muted small">Not assigned</span>
                  )}
                </td>
                <StatusCell req={r} />
                <td>
                  <div className="d-flex gap-1 flex-wrap">
                    {isAdmin && !r.hrApproved.at && ['PENDING', 'SUBMITTED'].includes(r.status) && (
                      <Button size="sm" variant="outline-success"
                        disabled={hrApprove.isPending}
                        onClick={() => hrApprove.mutate(r.id)}>
                        HR 
                      </Button>
                    )}
                    {isDirector && r.hrApproved.at && !r.directorApproved.at && (
                      <Button size="sm" variant="success"
                        disabled={dirApprove.isPending}
                        onClick={() => dirApprove.mutate(r.id)}>
                        <i className="bi bi-award me-1" />MD Approve
                      </Button>
                    )}
                    {isAdmin && r.status === 'APPROVED' && !r.assignedTo && (
                      <Button size="sm" variant="outline-primary" onClick={() => setAssignReq(r)}>
                        Assign
                      </Button>
                    )}
                    {isAdmin && ['ASSIGNED', 'IN_PROGRESS', 'APPROVED'].includes(r.status) && (
                      <Button size="sm" variant="outline-secondary" onClick={() => setProgressReq(r)}>
                        Progress
                      </Button>
                    )}
                    {isAdmin && ['ASSIGNED', 'IN_PROGRESS'].includes(r.status) && (
                      <Button size="sm" variant="outline-success" onClick={() => setCompleteReq(r)}>
                         Complete
                      </Button>
                    )}
                    {isAdmin && r.status === 'APPROVED' && r.purchaseOrders.length === 0 && (
                      <Button size="sm" variant="outline-info" onClick={() => setPoReq(r)}>
                        Create PO
                      </Button>
                    )}
                    {isAdmin && ['PENDING', 'SUBMITTED'].includes(r.status) && (
                      <Button size="sm" variant="outline-danger" onClick={() => setRejectReq(r)}>
                        Reject
                      </Button>
                    )}
                    {mayRevoke(r) && (
                      <Button size="sm" variant="outline-danger" onClick={() => setRevokeReq(r)}>
                        ↩ Revoke Approval
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {rejectReq && (
        <ApprovalModal requisition={rejectReq} action="REJECT" onClose={() => setRejectReq(null)} />
      )}
      {assignReq && <AssignModal requisition={assignReq} onClose={() => setAssignReq(null)} />}
      {progressReq && <ProgressModal requisition={progressReq} onClose={() => setProgressReq(null)} />}
      {completeReq && <CompleteModal requisition={completeReq} onClose={() => setCompleteReq(null)} />}
      {poReq && <PurchaseOrderModal requisition={poReq} onClose={() => setPoReq(null)} />}
      {revokeReq && <RevokeApprovalModal requisition={revokeReq} onClose={() => setRevokeReq(null)} />}
      {detailReq && <RequisitionDetailModal req={detailReq} onClose={() => setDetailReq(null)} />}
    </>
  );
}

// ── Suppliers Tab ─────────────────────────────────────────────────────────────

function SuppliersTab() {
  const [showAdd, setShowAdd] = useState(false);
  const { data: suppliers = [], isLoading } = useSuppliers();

  return (
    <>
      <div className="d-flex align-items-center justify-content-between mb-3">
        <span className="fw-semibold">Suppliers</span>
        <RoleGuard allowedRoles={[ROLES.DIRECTOR, ROLES.MD, ROLES.ASSISTANT_MANAGER, ROLES.ADMINISTRATOR]}>
          <Button size="sm" style={{ background: NAVY, borderColor: NAVY }} onClick={() => setShowAdd(true)}>
            + Add Supplier
          </Button>
        </RoleGuard>
      </div>

      {isLoading ? (
        <div className="text-center py-4"><Spinner animation="border" size="sm" /></div>
      ) : (
        <Table striped responsive className="small">
          <thead className="table-light">
            <tr><th>Name</th><th>Contact</th><th>Phone</th><th>Email</th><th>Categories</th></tr>
          </thead>
          <tbody>
            {suppliers.length === 0 ? (
              <tr><td colSpan={5} className="text-center text-muted py-4">No suppliers yet</td></tr>
            ) : suppliers.map((s) => (
              <tr key={s.id}>
                <td className="fw-medium">{s.name}</td>
                <td>{s.contactPerson ?? '—'}</td>
                <td>{s.phone ?? '—'}</td>
                <td>{s.email ?? '—'}</td>
                <td>
                  {s.itemCategories.map((c) => (
                    <Badge key={c} bg="secondary" className="me-1" style={{ fontSize: '0.6rem' }}>{c}</Badge>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {showAdd && <SupplierFormModal onClose={() => setShowAdd(false)} />}
    </>
  );
}

// ── Approved totals ───────────────────────────────────────────────────────────
// The figures the MD asked for: what requisitions have cost the business once
// approved, and what is still waiting. Rendered for the same roles the
// /requisitions/dashboard endpoint allows, so the tiles never 403.
//
// Each tile links into the Manage tab with its filter already applied, so the
// number on the tile and the rows under it always agree: the same status list
// and the same month boundary the endpoint counts with.

/** The status list behind "assigned & completed" — KPI and drill-down share it. */
const OUT_STATUSES = 'ASSIGNED,IN_PROGRESS,COMPLETED';

/**
 * Two honest numbers, no more: every requisition in the current window, and
 * how much of it has been handed out. Both follow the filter panel's date
 * range, so switching period switches the tiles with it.
 */
function RequisitionTotals({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) {
  const { data, isLoading } = useRequisitionDashboard(dateFrom, dateTo);
  if (isLoading || !data) return null;

  const ugx = (n: number) => `UGX ${n.toLocaleString()}`;
  const rangeQs = dateFrom || dateTo
    ? `&from=${dateFrom || ''}&to=${dateTo || ''}`
    : '';

  return (
    <>
      <Row className="g-3 mb-3">
        <Col xs={6} md={6}>
          <StatCard
            label="Total Requisitions"
            value={ugx(data.totalRequisitions)}
            icon={<i className="bi bi-files" />}
            colour="navy"
            subtext={`${data.requisitionsCount} requisition(s) — click to view`}
            linkTo={`/requisitions?tab=manage${rangeQs}`}
          />
        </Col>
        <Col xs={6} md={6}>
          <StatCard
            label="Assigned & Completed"
            value={ugx(data.totalAssignedCompleted)}
            icon={<i className="bi bi-cash-coin" />}
            colour="amber"
            subtext={`${data.assignedCompletedCount} handed out — click to view`}
            linkTo={`/requisitions?tab=manage&status=${OUT_STATUSES}${rangeQs}`}
          />
        </Col>
      </Row>
      {/* The queues: what still needs a signature, what is late. */}
      <Row className="g-3 mb-4">
        <Col xs={6} md={4}>
          <StatCard
            label="Pending Approvals"
            value={data.pendingApprovals}
            icon={<i className="bi bi-hourglass-split" />}
            colour={data.pendingApprovals > 0 ? 'amber' : 'green'}
            subtext={data.pendingApprovals > 0 ? 'Click to review' : undefined}
            linkTo="/requisitions?tab=manage&status=PENDING,SUBMITTED"
          />
        </Col>
        <Col xs={6} md={4}>
          <StatCard
            label="Overdue Deliveries"
            value={data.overdueDeliveries}
            icon={<i className="bi bi-truck" />}
            colour={data.overdueDeliveries > 0 ? 'red' : 'green'}
            subtext={data.overdueDeliveries > 0 ? 'Click to view late POs' : undefined}
            linkTo="/requisitions?tab=manage&overdue=true"
          />
        </Col>
      </Row>
    </>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

/** The drill-down filters a KPI tile puts in the URL, read back on mount. */
function filtersFromSearchParams(sp: URLSearchParams): RequisitionFilters {
  return {
    ...EMPTY_REQUISITION_FILTERS,
    status:   sp.get('status') ?? '',
    dateFrom: sp.get('from')   ?? '',
    dateTo:   sp.get('to')     ?? '',
    overdue:  sp.get('overdue') === 'true',
  };
}

export default function RequisitionsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const canManage = [ROLES.DIRECTOR, ROLES.MD, ROLES.ASSISTANT_MANAGER, ROLES.ADMINISTRATOR].includes(user?.role as any);

  // The tab lives in the URL so a KPI tile can deep-link straight into Manage
  // with its filter applied. Anything but 'manage'/'suppliers' falls back to
  // 'mine', and a non-approver landing on ?tab=manage is dropped to 'mine'
  // rather than shown an empty tab they cannot use.
  const urlTab = searchParams.get('tab');
  const activeTab = urlTab === 'manage' && canManage ? 'manage'
    : urlTab === 'suppliers' ? 'suppliers'
    : 'mine';

  // Filters live at page level: the KPI tiles above and the Manage tab below
  // read the same state, so the date range in the panel drives the tiles too.
  const [filters, setFilters] = useState<RequisitionFilters>(() => filtersFromSearchParams(searchParams));
  // A KPI drill-down lands in the URL — re-seed the panel (and the tiles'
  // window) from it.
  const spKey = searchParams.toString();
  useEffect(() => { setFilters(filtersFromSearchParams(searchParams)); }, [spKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectTab = (key: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (key && key !== 'mine') next.set('tab', key);
    else next.delete('tab');
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="py-4 px-3">
      <Breadcrumb className="mb-3 small">
        <Breadcrumb.Item onClick={() => navigate('/dashboard')} style={{ cursor: 'pointer' }}>Dashboard</Breadcrumb.Item>
        <Breadcrumb.Item active>Requisitions</Breadcrumb.Item>
      </Breadcrumb>

      <h4 className="fw-bold mb-4" style={{ color: NAVY }}>Requisitions</h4>

      {canManage && <RequisitionTotals dateFrom={filters.dateFrom} dateTo={filters.dateTo} />}

      <Card className="border-0 shadow-sm">
        <Card.Body>
          <Tabs activeKey={activeTab} onSelect={selectTab} className="mb-3">
            <Tab eventKey="mine" title="My Requisitions">
              <MyRequisitionsTab />
            </Tab>
            {canManage && (
              <Tab eventKey="manage" title={<span style={{ color: "#0d6efd", fontWeight: 600 }}>Manage</span>}>
                <ManageTab filters={filters} onFiltersChange={setFilters} />
              </Tab>
            )}
            <Tab eventKey="suppliers" title="Suppliers">
              <SuppliersTab />
            </Tab>
          </Tabs>
        </Card.Body>
      </Card>
    </div>
  );
}
