import { computed, Injectable, signal } from '@angular/core';

export interface SelectedUser {
  _id: string;
  name: string;
}

@Injectable({ providedIn: 'root' })
export class CurrentUserService {
  private readonly selected = signal<SelectedUser | null>(null);
  readonly user = this.selected.asReadonly();
  readonly userId = computed(() => this.selected()?._id ?? null);
  select(user: SelectedUser): void { this.selected.set({ _id: user._id, name: user.name }); }
  clear(): void { this.selected.set(null); }
}
