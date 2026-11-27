import { useState } from 'react';
import { Button, Form, Modal, Row, Col, Spinner } from 'react-bootstrap';
import {
  ROLE_CONFIG, type StaffRole,
  generatePassword,
} from '@security360/shared';
import TemporaryPasswordField from '../common/TemporaryPasswordField';
import { useRoles } from '../../hooks/useRoles';
import { rolesApi } from '../../lib/roles.api';
import { useQueryClient } from '@tanstack/react-query';
import { useHasPermission } from '../../context/AuthContext';
import { useStaffPositions } from '../../hooks/useSettings';
import { useCreateStaff } from '../../hooks/useStaff';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../lib/api';

interface CreateStaffModalProps {
  show:      boolean;
  onClose:   () => void;
  onSuccess: () => void;
}

/**
 * A fresh form each time it opens, carrying a password already generated: the
 * person doing the inviting usually needs to read the credentials out on the
 * spot, and a blank box makes them invent one.
 */
const emptyForm = () => ({
  name:       '',
  email:      '',
  role:       '' as StaffRole | '',
  phone:      '',
  department: '',
  jobTitle:   '',
  password:   generatePassword(),
});

export default function CreateStaffModal({ show, onClose, onSuccess }: CreateStaffModalProps) {
  const [form, setForm]   = useState(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [showCreateRole, setShowCreateRole] = useState(false);
  const [newRoleLabel, setNewRoleLabel] = useState('');
  const [creatingRole, setCreatingRole] = useState(false);
  const queryClient = useQueryClient();
  const canManageRoles = useHasPermission('roles.manage');
  const create            = useCreateStaff();
  const { showToast }     = useToast();

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm(f => ({ ...f, [key]: value }));

  // Roles are rows now — created and disabled at runtime — so the list comes from
  // the API rather than a constant that would never show a new one.
  const { data: assignableRoles = [], isLoading: rolesLoading } = useRoles(true);
  // Positions come from the database now, so a title added in Settings appears
  // here without a release. Only active ones are offered.
  const { data: positions = [], isLoading: loadingPositions } = useStaffPositions(true);
  const positionDepartments = [...new Set(positions.map(p => p.department))];
  const roleConfig = form.role ? (assignableRoles.find(r => r.name === form.role) ?? null) : null;

  const handleCreateRole = async () => {
    const label = newRoleLabel.trim();
    if (label.length < 2) return setError('Give the role a name of at least 2 characters.');
    setCreatingRole(true);
    setError(null);
    try {
      const created = await rolesApi.create({ label });
      await queryClient.invalidateQueries({ queryKey: ['roles'] });
      set('role', created.name as any);
      setShowCreateRole(false);
      setNewRoleLabel('');
    } catch (err: any) {
      setError(err?.response?.data?.message ?? 'Failed to create the role.');
    } finally {
      setCreatingRole(false);
    }
  };

  const handleClose = () => {
    setForm(emptyForm());
    setError(null);
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (form.name.trim().length < 2)  return setError('Enter the staff member’s full name.');
    if (!form.email.trim())           return setError('An email address is required — it is their login.');
    if (!form.role)                   return setError('Select a role so the account knows what it may reach.');
    // Caught here rather than after the round-trip, where the server rejects it anyway.
    if (form.password && form.password.length < 8) {
      return setError('A password must be at least 8 characters. Leave it blank to generate one.');
    }

    create.mutate(
      {
        name:       form.name.trim(),
        email:      form.email.trim().toLowerCase(),
        role:       form.role,
        phone:      form.phone.trim()      || null,
        department: form.department.trim() || null,
        jobTitle:   (form.jobTitle.trim() || null) as never,
        ...(form.password ? { password: form.password } : {}),
      },
      {
        onSuccess: () => {
          showToast(
            `${form.name.trim()}’s account is ready. Login details sent to ${form.email.trim()}.`,
            'success',
            6000,
          );
          setForm(emptyForm());
          onSuccess();
        },
        onError: (err) => setError(getApiErrorMessage(err, 'Failed to create the account.')),
      },
    );
  };

  return (
    <Modal show={show} onHide={handleClose} centered size="lg" backdrop="static">
      <Form onSubmit={handleSubmit}>
        <Modal.Header closeButton>
          <Modal.Title style={{ fontSize: '1.05rem', fontWeight: 700, color: '#1B3A6B' }}>
             Invite Team Member
          </Modal.Title>
        </Modal.Header>

        <Modal.Body>
          <div
            style={{
              background:   '#EBF5FB',
              borderRadius: '0.375rem',
              padding:      '10px 14px',
              marginBottom: '16px',
              fontSize:     '0.78rem',
              color:        '#1B3A6B',
              borderLeft:   '3px solid #1B3A6B',
            }}
          >
            ℹ This creates an employee profile and a system login in one step. The new
            team member will receive their login credentials by email.
          </div>

          {error && (
            <div
              style={{
                background:   '#FDECEA',
                border:       '1px solid #F5C6CB',
                borderRadius: '0.375rem',
                padding:      '8px 12px',
                marginBottom: '14px',
                fontSize:     '0.82rem',
                color:        '#C0392B',
              }}
            >
              {error}
            </div>
          )}

          <Row>
            <Col md={6}>
              <Form.Group className="mb-3">
                <Form.Label className="fw-bold small">
                  Full Name <span className="text-danger">*</span>
                </Form.Label>
                <Form.Control
                  size="sm"
                  value={form.name}
                  onChange={e => set('name', e.target.value)}
                  placeholder="e.g. Alice Nakato"
                  autoFocus
                />
              </Form.Group>
            </Col>
            <Col md={6}>
              <Form.Group className="mb-3">
                <Form.Label className="fw-bold small">
                  Email Address <span className="text-danger">*</span>
                </Form.Label>
                <Form.Control
                  size="sm"
                  type="email"
                  value={form.email}
                  onChange={e => set('email', e.target.value)}
                  placeholder="name@example.com"
                />
                <Form.Text className="text-muted">This is what they log in with.</Form.Text>
              </Form.Group>
            </Col>
          </Row>

          <Form.Group className="mb-3">
            <Form.Label className="fw-bold small">
              Role <span className="text-danger">*</span>
            </Form.Label>
            <Form.Select
              size="sm"
              value={form.role}
              onChange={e => set('role', e.target.value as StaffRole | '')}
            >
              <option value="">{rolesLoading ? 'Loading roles…' : '— Select role —'}</option>
              {assignableRoles.map(r => (
                <option key={r.name} value={r.name}>
                  {ROLE_CONFIG[r.name]?.icon ?? '•'} {r.label}
                </option>
              ))}
            </Form.Select>
            {roleConfig?.description && (
              <div
                style={{
                  background:   '#EBF5FB',
                  borderRadius: '0.375rem',
                  padding:      '8px 12px',
                  marginTop:    '6px',
                  fontSize:     '0.78rem',
                  color:        '#1B3A6B',
                }}
              >
                ℹ {roleConfig.description}
              </div>
            )}
          </Form.Group>

          {canManageRoles && (
            <div style={{ marginTop: '-4px', marginBottom: '12px' }}>
              {!showCreateRole ? (
                <Button variant="link" size="sm" className="p-0" style={{ fontSize: '0.78rem' }} onClick={() => setShowCreateRole(true)}>
                  + Create new role
                </Button>
              ) : (
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <Form.Control
                    size="sm"
                    value={newRoleLabel}
                    onChange={e => setNewRoleLabel(e.target.value)}
                    placeholder="New role name (e.g. Receptionist)"
                    autoFocus
                  />
                  <Button size="sm" variant="primary" onClick={handleCreateRole} disabled={creatingRole}>
                    {creatingRole ? 'Creating...' : 'Create'}
                  </Button>
                  <Button size="sm" variant="outline-secondary" onClick={() => { setShowCreateRole(false); setNewRoleLabel(''); }}>
                    Cancel
                  </Button>
                </div>
              )}
            </div>
          )}

          <Row>
            <Col md={4}>
              <Form.Group className="mb-3">
                <Form.Label className="fw-bold small">
                  Phone <span className="text-muted fw-normal">(optional)</span>
                </Form.Label>
                <Form.Control
                  size="sm"
                  value={form.phone}
                  onChange={e => set('phone', e.target.value)}
                  placeholder="+256 772 000000"
                />
              </Form.Group>
            </Col>
            <Col md={4}>
              <Form.Group className="mb-3">
                <Form.Label className="fw-bold small">
                  Department <span className="text-muted fw-normal">(optional)</span>
                </Form.Label>
                <Form.Control
                  size="sm"
                  value={form.department}
                  onChange={e => set('department', e.target.value)}
                  placeholder="e.g. Operations"
                />
              </Form.Group>
            </Col>
            <Col md={4}>
              <Form.Group className="mb-3">
                <Form.Label className="fw-bold small">
                  Job Title <span className="text-muted fw-normal">(optional)</span>
                </Form.Label>
                <Form.Select
                  size="sm"
                  value={form.jobTitle}
                  onChange={e => set('jobTitle', e.target.value)}
                  disabled={loadingPositions}
                >
                  <option value="">
                    {loadingPositions ? 'Loading positions…' : '— Select position —'}
                  </option>
                  {positionDepartments.map(dept => (
                    <optgroup key={dept} label={dept}>
                      {positions.filter(p => p.department === dept).map(p => (
                        <option key={p.id} value={p.code}>
                          {p.title}{p.grade ? ` (${p.grade})` : ''}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Form.Select>
                <Form.Text className="text-muted">
                  A label only — the system role below is what grants access.
                  Positions are managed in Settings → Positions.
                </Form.Text>
              </Form.Group>
            </Col>
          </Row>

          <TemporaryPasswordField
            value={form.password}
            onChange={next => set('password', next)}
            hint={
              <>
                Share this with the team member — it is also emailed to{' '}
                {form.email.trim() || 'their email address'}. They should change it on
                first login.
              </>
            }
          />
        </Modal.Body>

        <Modal.Footer>
          <Button variant="outline-secondary" size="sm" onClick={handleClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={create.isPending}>
            {create.isPending ? <Spinner size="sm" animation="border" /> : 'Create Account & Send Credentials'}
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
