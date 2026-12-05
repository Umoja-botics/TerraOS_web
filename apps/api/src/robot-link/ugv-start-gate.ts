/**
 * START UGV différé — logique pure (comportement hérité de l'ancien bridge HTTP).
 *
 * Après un chargement de mission, le coordinator Terra doit avoir accepté les
 * waypoints avant de recevoir START : il le signale par un statut
 * IDLE avec total_wp > 0 (il n'émet jamais READY). Un START reçu avant est
 * mis en attente puis libéré à ce moment-là.
 */
export class UgvStartGate {
  private state = 'IDLE';
  private totalWp = 0;
  private pending = false;

  /** Une mission vient d'être chargée : la disponibilité doit être reconfirmée. */
  onMissionLoaded(): void {
    this.totalWp = 0;
  }

  /** @returns true si START peut partir tout de suite, false s'il est différé. */
  requestStart(): boolean {
    if (this.isReady()) return true;
    this.pending = true;
    return false;
  }

  /** PAUSE / CANCEL / STOP annulent un START en attente. */
  cancelPending(): void {
    this.pending = false;
  }

  /** @returns true si un START en attente doit être envoyé maintenant. */
  onMissionStatus(state: string, totalWp: number): boolean {
    this.state = state.toUpperCase();
    this.totalWp = totalWp;
    if (this.state === 'RUNNING') {
      this.pending = false;
      return false;
    }
    if (this.pending && this.isReady()) {
      this.pending = false;
      return true;
    }
    return false;
  }

  get hasPendingStart(): boolean {
    return this.pending;
  }

  private isReady(): boolean {
    return this.state === 'IDLE' && this.totalWp > 0;
  }
}
