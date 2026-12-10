import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, finalize, map, shareReplay, tap } from 'rxjs';
import { CreateUserDto } from '../features/users/models/user.model';
import { API_URL } from './api.config';
import { CurrentUserService } from './current-user.service';

export interface AuthUser { _id: string; name: string; email: string; }
interface AuthResponse { token: string; }
interface TokenPayload { sub: string; email: string; name: string; iat: number; exp: number; }

function decodeToken(token: string): TokenPayload {
  const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const json = decodeURIComponent(
    atob(base64).split('').map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''),
  );
  return JSON.parse(json) as TokenPayload;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly currentUser = inject(CurrentUserService);

  private readonly tokenState = signal<string | null>(null);
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private refreshInProgress$: Observable<AuthResponse> | null = null;

  readonly token = this.tokenState.asReadonly();
  readonly isLoggedIn = computed(() => this.tokenState() !== null);

  register(user: CreateUserDto): Observable<AuthUser> {
    return this.http.post<AuthUser>(`${API_URL}/auth/register`, user);
  }

  login(email: string, password: string): Observable<AuthUser> {
    return this.http
      .post<AuthResponse>(`${API_URL}/auth/login`, { email, password }, { withCredentials: true })
      .pipe(
        tap(({ token }) => this.setSession(token)),
        map(({ token }) => { const p = decodeToken(token); return { _id: p.sub, name: p.name, email: p.email }; }),
      );
  }

  refresh(): Observable<AuthResponse> {
    if (!this.refreshInProgress$) {
      this.refreshInProgress$ = this.http
        .post<AuthResponse>(`${API_URL}/auth/refresh`, {}, { withCredentials: true })
        .pipe(
          tap(({ token }) => this.setSession(token)),
          finalize(() => (this.refreshInProgress$ = null)),
          shareReplay(1),
        );
    }
    return this.refreshInProgress$;
  }

  logout(): void {
    this.http.post(`${API_URL}/auth/logout`, {}, { withCredentials: true }).subscribe({ error: () => undefined });
    this.clearSession();
    this.router.navigate(['/login']);
  }

  clearSession(): void {
    clearTimeout(this.refreshTimer);
    this.tokenState.set(null);
    this.currentUser.clear();
  }

  private setSession(token: string): void {
    const payload = decodeToken(token);
    this.tokenState.set(token);
    this.currentUser.select({ _id: payload.sub, name: payload.name });
    this.scheduleRefresh(payload.exp);
  }

  private scheduleRefresh(exp: number): void {
    clearTimeout(this.refreshTimer);
    const msLeft = exp * 1000 - Date.now();
    this.refreshTimer = setTimeout(
      () => this.refresh().subscribe({ error: () => this.clearSession() }),
      Math.max(msLeft - 30_000, 0),
    );
  }
}