import { OrganizationDeletionError } from '../../errors/deletion/organization-deletion.error.js';
import type { OrganizationDeletionLookup } from '../../value-objects/deletion/organization-deletion-lookup.value-object.js';
import type { OrganizationDeletionOutcome } from '../../value-objects/deletion/organization-deletion-outcome.value-object.js';
import type { OrganizationDeletionSnapshot } from '../../value-objects/deletion/organization-deletion-snapshot.value-object.js';

/**
 * Class OrganizationDeletion
 *
 * @description
 * The deletion state task-service keeps for one organization, ordered by `deletionSequence`
 * ("Ordering of the deletion events" of `asyncapi/organization-service.yaml`):
 *
 * - a scheduling or a cancellation changes the state only when its sequence is greater than the
 *   highest applied, which it then becomes; an older one is `stale` (a cancellation of deletion A
 *   after the scheduling of deletion B, or a scheduling after its own cancellation);
 * - `organization.deleted.v1` is final and wins whatever the sequence applied: it records the
 *   tombstone, and every later event of the organization is `dropped`;
 * - the only state effect of task-service is its public intake forms (the `x-consumers` entry of
 *   task-service there): stopped at the scheduling and at the final deletion, started again at a
 *   cancellation;
 * - a stop whose events were missed is reconciled from organization-service ("Reconciliation of the
 *   stops" there): a pending deletion of the export is applied as its scheduling, and a lookup
 *   answer is applied by `reconcile`. A `deleted` answer records the terminal fence, which drops
 *   every later scheduling and cancellation whatever its sequence but not the final deletion,
 *   which alone records the tombstone.
 *
 * Immutable: each transition returns the next state.
 */
export class OrganizationDeletion {
  // #region Properties
  /** The state, as stored. */
  public readonly snapshot: OrganizationDeletionSnapshot;
  // #endregion

  // #region Constructor
  /**
   * Checks the stored invariants: a tombstone stops the intake, an erasure needs a tombstone, the
   * `deleteAt` of a stop is kept only while a scheduling stops the intake, and a final sequence
   * belongs to an observed final deletion.
   */
  private constructor(snapshot: OrganizationDeletionSnapshot) {
    if (!Number.isInteger(snapshot.appliedSequence) || snapshot.appliedSequence < 0) {
      throw new OrganizationDeletionError('invalid-sequence');
    }
    if (snapshot.deletedAt !== null && !snapshot.intakeStopped) {
      throw new OrganizationDeletionError('invalid-state');
    }
    if (snapshot.erasedAt !== null && snapshot.deletedAt === null) {
      throw new OrganizationDeletionError('invalid-state');
    }
    if (
      snapshot.stopDeleteAt !== null &&
      (!snapshot.intakeStopped || snapshot.deletedAt !== null)
    ) {
      throw new OrganizationDeletionError('invalid-state');
    }
    if (snapshot.finalSequence !== null) {
      OrganizationDeletion.check(snapshot.finalSequence);
      if (!snapshot.finalDeletionObserved) throw new OrganizationDeletionError('invalid-state');
    }
    this.snapshot = snapshot;
  }
  // #endregion

  // #region Methods
  /** The state of an organization no deletion event reached yet. */
  public static initial(organizationId: string): OrganizationDeletion {
    return new OrganizationDeletion({
      organizationId,
      appliedSequence: 0,
      intakeStopped: false,
      stopDeleteAt: null,
      finalDeletionObserved: false,
      finalSequence: null,
      deletedAt: null,
      erasedAt: null,
    });
  }

  /** Rebuilds a stored state, refusing one that breaks an invariant. */
  public static restore(snapshot: OrganizationDeletionSnapshot): OrganizationDeletion {
    return new OrganizationDeletion(snapshot);
  }

  /** Whether the organization is deleted for good (its tombstone exists). */
  public isDeleted(): boolean {
    return this.snapshot.deletedAt !== null;
  }

  /** Whether the erasure of its data still has to run. */
  public awaitsErasure(): boolean {
    return this.snapshot.deletedAt !== null && this.snapshot.erasedAt === null;
  }

  /**
   * Applies `organization.deletion-scheduled.v1`, or a scheduling of the pending-deletion export
   * or of a `pending-deletion` lookup answer: the intake stops, until a newer cancellation.
   *
   * @param sequence - Its `deletionSequence`.
   * @param deleteAt - Its `deleteAt`, when the organization was to be deleted.
   */
  public schedule(
    sequence: number,
    deleteAt: Date,
  ): readonly [OrganizationDeletionOutcome, OrganizationDeletion] {
    return this.transition(sequence, deleteAt);
  }

  /** Applies `organization.deletion-cancelled.v1`: the intake starts again. */
  public cancel(sequence: number): readonly [OrganizationDeletionOutcome, OrganizationDeletion] {
    return this.transition(sequence, null);
  }

  /**
   * Applies `organization.deleted.v1`, or its tombstone found in the export of organization-service:
   * final whatever the sequence applied and whatever the terminal fence; a second one changes
   * nothing.
   *
   * @param sequence - Its `deletionSequence`, or `null` for a tombstone of the export, which has
   * none.
   * @param at - When it was deleted.
   */
  public delete(
    sequence: number | null,
    at: Date,
  ): readonly [OrganizationDeletionOutcome, OrganizationDeletion] {
    if (sequence !== null) OrganizationDeletion.check(sequence);
    if (this.isDeleted()) return ['dropped', this];
    return [
      'applied',
      new OrganizationDeletion({
        ...this.snapshot,
        appliedSequence: Math.max(this.snapshot.appliedSequence, sequence ?? 0),
        intakeStopped: true,
        stopDeleteAt: null,
        finalDeletionObserved: true,
        finalSequence: sequence ?? this.snapshot.finalSequence,
        deletedAt: at,
      }),
    ];
  }

  /**
   * Applies the answer of organization-service's lookup to a stop the pending-deletion export did
   * not list (step 2 of "Reconciliation of the stops" of `asyncapi/organization-service.yaml`),
   * against the sequence applied now, so an event applied since the stop was listed wins:
   *
   * - `active` with a sequence at least the applied one releases the stop and records that
   *   sequence as the cancellation;
   * - `pending-deletion` with a greater sequence is applied as its scheduling;
   * - `deleted` keeps the stop and records the terminal fence with its sequence, when not `null`;
   * - anything else, and any answer once the tombstone or the fence is recorded, changes nothing.
   *
   * Returns this same instance when nothing changes.
   */
  public reconcile(lookup: OrganizationDeletionLookup): OrganizationDeletion {
    if (this.isDeleted() || this.snapshot.finalDeletionObserved) return this;
    switch (lookup.status) {
      case 'active':
        if (!Number.isInteger(lookup.deletionSequence) || lookup.deletionSequence < 0) {
          throw new OrganizationDeletionError('invalid-sequence');
        }
        if (!this.snapshot.intakeStopped || lookup.deletionSequence < this.snapshot.appliedSequence)
          return this;
        return new OrganizationDeletion({
          ...this.snapshot,
          appliedSequence: lookup.deletionSequence,
          intakeStopped: false,
          stopDeleteAt: null,
        });
      case 'pending-deletion':
        return this.schedule(lookup.deletionSequence, lookup.deleteAt)[1];
      case 'deleted':
        if (lookup.deletionSequence !== null) OrganizationDeletion.check(lookup.deletionSequence);
        return new OrganizationDeletion({
          ...this.snapshot,
          finalDeletionObserved: true,
          finalSequence: lookup.deletionSequence,
        });
    }
  }

  /** Records the end of the erasure; it needs the tombstone. */
  public finishErasure(at: Date): OrganizationDeletion {
    if (!this.isDeleted()) throw new OrganizationDeletionError('not-deleted');
    if (this.snapshot.erasedAt !== null) return this;
    return new OrganizationDeletion({ ...this.snapshot, erasedAt: at });
  }

  /**
   * Applies a scheduling (with its `deleteAt`) or a cancellation (`null`) by its sequence; after
   * the tombstone or the terminal fence it is `dropped` whatever its sequence.
   */
  private transition(
    sequence: number,
    stopDeleteAt: Date | null,
  ): readonly [OrganizationDeletionOutcome, OrganizationDeletion] {
    OrganizationDeletion.check(sequence);
    if (this.isDeleted() || this.snapshot.finalDeletionObserved) return ['dropped', this];
    if (sequence <= this.snapshot.appliedSequence) return ['stale', this];
    return [
      'applied',
      new OrganizationDeletion({
        ...this.snapshot,
        appliedSequence: sequence,
        intakeStopped: stopDeleteAt !== null,
        stopDeleteAt,
      }),
    ];
  }

  /** A `deletionSequence` is a positive integer (`minimum: 1` in the contract). */
  private static check(sequence: number): void {
    if (!Number.isInteger(sequence) || sequence < 1) {
      throw new OrganizationDeletionError('invalid-sequence');
    }
  }
  // #endregion
}
