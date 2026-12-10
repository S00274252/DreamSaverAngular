import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { API_URL } from './api.config';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { CurrentUserService } from './current-user.service';

function fakeToken(expiresInSeconds: number): string {
  const payload = btoa(
    JSON.stringify({ sub: 'u1', email: 'a@b.c', name: 'Roman', exp: Math.floor(Date.now() / 1000) + expiresInSeconds }),
  );
  return `header.${payload}.signature`;
}

describe('AuthService and authInterceptor', () => {
  let http: HttpTestingController;
  let auth: AuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'login', children: [] }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  it('starts logged out and keeps the token out of localStorage', () => {
    expect(auth.isLoggedIn()).toBe(false);
    auth.login('a@b.c', 'pw').subscribe();
    http.expectOne(`${API_URL}/auth/login`).flush({ token: fakeToken(900) });

    expect(auth.isLoggedIn()).toBe(true);
    expect(TestBed.inject(CurrentUserService).user()?.name).toBe('Roman');
    expect(JSON.stringify(localStorage)).not.toContain('header.');
  });

  it('login sends credentials so the refresh cookie can be set', () => {
    auth.login('a@b.c', 'pw').subscribe();
    const req = http.expectOne(`${API_URL}/auth/login`);
    expect(req.request.withCredentials).toBe(true);
    req.flush({ token: fakeToken(900) });
  });

  it('adds the bearer token to API requests', () => {
    const token = fakeToken(900);
    auth.login('a@b.c', 'pw').subscribe();
    http.expectOne(`${API_URL}/auth/login`).flush({ token });

    TestBed.inject(HttpClient).get(`${API_URL}/deposits`).subscribe();
    const req = http.expectOne(`${API_URL}/deposits`);
    expect(req.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    req.flush([]);
  });

  it('refreshes once on a 401 and retries the original request', () => {
    auth.login('a@b.c', 'pw').subscribe();
    http.expectOne(`${API_URL}/auth/login`).flush({ token: fakeToken(900) });

    let result: unknown;
    TestBed.inject(HttpClient).get(`${API_URL}/deposits`).subscribe((r) => (result = r));
    http.expectOne(`${API_URL}/deposits`).flush({}, { status: 401, statusText: 'Unauthorized' });

    const newToken = fakeToken(900);
    const refresh = http.expectOne(`${API_URL}/auth/refresh`);
    expect(refresh.request.withCredentials).toBe(true);
    refresh.flush({ token: newToken });

    const retry = http.expectOne(`${API_URL}/deposits`);
    expect(retry.request.headers.get('Authorization')).toBe(`Bearer ${newToken}`);
    retry.flush(['ok']);
    expect(result).toEqual(['ok']);
  });

  it('logs out locally when the refresh fails', () => {
    auth.login('a@b.c', 'pw').subscribe();
    http.expectOne(`${API_URL}/auth/login`).flush({ token: fakeToken(900) });

    TestBed.inject(HttpClient).get(`${API_URL}/deposits`).subscribe({ error: () => undefined });
    http.expectOne(`${API_URL}/deposits`).flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectOne(`${API_URL}/auth/refresh`).flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(auth.isLoggedIn()).toBe(false);
  });
});