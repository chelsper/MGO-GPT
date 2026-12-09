// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ auth: vi.fn(), user: vi.fn(), access: vi.fn(), save: vi.fn() }));
vi.mock('@/auth', () => ({ auth: m.auth }));
vi.mock('@/app/api/utils/getOrCreateUser', () => ({ default: m.user }));
vi.mock('@/app/api/utils/ensureAppSchema', () => ({ default: vi.fn() }));
vi.mock('@/app/api/utils/reportAccess', () => ({ getReportAccessForUser: m.access }));
vi.mock('@/app/api/utils/revenueForecastOverlaps', () => ({ saveForecastOverlap: m.save }));
import { POST } from './route';
const request = (body = { operation: 'save', revision: null, input: {} }, origin = 'https://app.test') => new Request('https://app.test/api/reports/fy-revenue-goals/forecast-overlaps', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) });
beforeEach(() => { vi.clearAllMocks(); m.auth.mockResolvedValue({ user: { email: 'test@example.test' } });
  m.user.mockResolvedValue({ id: 1, role: 'admin', active: true }); m.access.mockResolvedValue({ canView: true }); m.save.mockResolvedValue({ overlaps: { entries: [] } }); });
it.each(['mgo', 'executive', 'advancement_services'])('prevents %s from changing assumptions', async role => {
  m.user.mockResolvedValue({ id: 1, role, active: true }); expect((await POST(request())).status).toBe(403); expect(m.save).not.toHaveBeenCalled();
});
it('requires a signed-in active administrator and same-origin form', async () => {
  m.auth.mockResolvedValueOnce(null); expect((await POST(request())).status).toBe(401);
  m.user.mockResolvedValueOnce({ id: 1, role: 'admin', active: false }); expect((await POST(request())).status).toBe(403);
  expect((await POST(request(undefined, 'https://evil.test'))).status).toBe(403);
  expect((await POST(request(undefined, ''))).status).toBe(403); expect(m.save).not.toHaveBeenCalled();
});
it('passes only validated commands and the real actor, protects responses and hides internal errors', async () => {
  const response = await POST(request()); expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(m.save).toHaveBeenCalledWith({ operation: 'save', revision: null, input: {}, user: { id: 1, role: 'admin', active: true } });
  expect((await POST(request({ operation: 'save', revision: null, userId: 99 }))).status).toBe(400);
  expect((await POST(request({ operation: 'refresh', revision: null, input: {} }))).status).toBe(400);
  m.save.mockRejectedValueOnce(new Error('SECRET_DATABASE_ERROR'));
  const failed = await POST(request()); expect(failed.status).toBe(503); expect(await failed.text()).not.toContain('SECRET');
});
