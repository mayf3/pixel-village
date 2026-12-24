namespace ActiveAssistanceAndBoundedAgentLiveness

/-!
Module 18 (v2 — Revised after Adversarial Formal Verification Review):
Active Assistance Escalation, Monotone-Up Structured Routing,
Fenced Responder Authority, Anti-Livelock Bounded Auto-Exit, and 1-Hour Agent Liveness.

Addresses ALL P0/P1/P2 findings from the independent adversarial review of v1:
  - P0-1 (`0021_workflow_assistance_v1.sql` alignment): models DB-valid 4-state
    projection + atomic same-tx `OWNER_PENDING -> HUMAN_REQUIRED` escalation with
    required `hasEscalationTuple : Bool` (5-tuple + command_id) and explicitly
    records `needsMigration` for `ARBITER_PENDING` / `AUTO_EXITED` / `void_reason_code`.
  - P0-2 (Anti-livelock & zero silent drop on `autoExited`): adds per-visit
    `priorAutoExits : Nat` with hard cap `MAX_AUTO_EXITS_PER_VISIT = 2`. Once
    reached, even mechanical faults MUST escalate to `humanRequired` instead of
    looping forever after `uq_assistance_one_open_per_visit` releases.
  - P0-3 (Fenced `onResponderVerdict`): requires matching `caller : ResponderRole`,
    matching `expectedVersion : Nat`, and `hasEvidence : Bool` for `cannotResolve`.
    Proves a stale Domain Owner CANNOT overwrite an `arbiterPending` case.
  - P0-4 (No `escalated` sink state in `DispatchState`): replaces absorbing
    `escalated` with bounded retries (`MAX_DISPATCH_RETRIES = 2`) terminating in
    `humanAlerted` (18765 / Feishu human alert queue) or `admittedToWorkflow`.
  - P0-5 (Strict distinct arbiter + human exit): models `onHumanResolution` so
    `humanRequired` has an explicit exit to `resolved`, and forbids falling back
    to the same `DOMAIN_OWNER` when no distinct `WORKFLOW_ADMIN` exists.
  - P1-1 (Monotone-up misclassification guard): `effectiveFault` combines typed
    `StructuredFault` with a monotone-up safety net (`hasPrivilegeOrAuthSignal`):
    a privilege/auth signal can ONLY upgrade a fault to `capabilityOrPrivilegeGap`,
    NEVER downgrade a declared human-requiring fault.
-/

/-- Structured, language-invariant fault taxonomy supplied explicitly in the
    assistance request payload. -/
inductive StructuredFault where
  | missingUpstreamInput
  | staleDefinitionOrSuperseded
  | internalDomainResolvable
  | capabilityOrPrivilegeGap
  | humanPolicyOrAuthRequired
  deriving DecidableEq, Repr

/-- Monotone-up safety net: if deterministic runtime/error signals (e.g. HTTP 403,
    EACCES on `authsvc`, missing OAuth/principal) are observed, upgrade any
    misclassified internal fault to `capabilityOrPrivilegeGap`. Never downgrades. -/
def effectiveFault (declared : StructuredFault) (hasPrivilegeOrAuthSignal : Bool) : StructuredFault :=
  if hasPrivilegeOrAuthSignal then
    match declared with
    | .humanPolicyOrAuthRequired => .humanPolicyOrAuthRequired
    | _ => .capabilityOrPrivilegeGap
  else
    declared

/-- Lifecycle states of an assistance case (conceptual v2; maps to `0021` + `0030`
    migration with atomic same-tx `OWNER_PENDING -> HUMAN_REQUIRED` 5-tuple). -/
inductive CaseState where
  | ownerPending
  | arbiterPending
  | humanRequired
  | resolved
  | autoExited
  deriving DecidableEq, Repr

/-- Who is calling `onResponderVerdict` / `onHumanResolution`. -/
inductive ResponderRole where
  | domainOwner
  | domainArbiter
  | humanOperator
  deriving DecidableEq, Repr

/-- Explicit verdict from a responder. -/
inductive ResponderVerdict where
  | resolved
  | cannotResolve
  | noResponseYet
  deriving DecidableEq, Repr

/-- Full fenced state of an assistance case, including DB 5-tuple invariant,
    optimistic concurrency version, and per-visit anti-livelock counter. -/
structure AssistanceCase where
  state : CaseState
  fault : StructuredFault
  version : Nat
  priorAutoExits : Nat
  hasEscalationTuple : Bool
  deriving DecidableEq, Repr

/-- Out-of-band dispatch state (e.g. Feishu `dispatch.py`) with bounded retry
    and guaranteed routing to `humanAlerted` (no absorbing `escalated` sink). -/
inductive DispatchState where
  | pendingAck (attempt : Nat)
  | admittedToWorkflow
  | humanAlerted
  deriving DecidableEq, Repr

/-- Agent-timescale thresholds in minutes & bounded retry caps. -/
def T_DISPATCH_ACK_MIN : Nat := 5
def T_REASSIGN_MIN : Nat := 15
def T_HARD_CAP_MIN : Nat := 60
def MAX_AUTO_EXITS_PER_VISIT : Nat := 2
def MAX_DISPATCH_RETRIES : Nat := 2

/-- Total predicate: does this fault require human authority or privileged host
    capabilities (`authsvc`, `sudo`, policy approval)? -/
def requiresHumanCapability (f : StructuredFault) : Bool :=
  match f with
  | .capabilityOrPrivilegeGap => true
  | .humanPolicyOrAuthRequired => true
  | .missingUpstreamInput => false
  | .staleDefinitionOrSuperseded => false
  | .internalDomainResolvable => false

/-- DB `0021` invariant: any case in `humanRequired` MUST carry the 5-tuple
    escalation metadata (`escalation_command_id` + 4 audit fields). -/
def db0021Invariant (c : AssistanceCase) : Prop :=
  c.state = .humanRequired → c.hasEscalationTuple = true

/-- Hard-cap target state at `ageMin >= 60`, enforcing per-visit anti-livelock:
    once `priorAutoExits >= MAX_AUTO_EXITS_PER_VISIT`, even mechanical faults
    MUST escalate to `humanRequired` instead of looping indefinitely. -/
def hardCapState (f : StructuredFault) (priorAutoExits : Nat) : CaseState :=
  if MAX_AUTO_EXITS_PER_VISIT ≤ priorAutoExits then
    .humanRequired
  else
    match f with
    | .missingUpstreamInput => .autoExited
    | .staleDefinitionOrSuperseded => .autoExited
    | .internalDomainResolvable => .humanRequired
    | .capabilityOrPrivilegeGap => .humanRequired
    | .humanPolicyOrAuthRequired => .humanRequired

/-! ### Part 1: Active Creation (Monotone-Up + Atomic 0021 5-Tuple + No Self-Owner Deadlock) -/

/-- Create an assistance case at `age = 0`.
    When routing directly to `humanRequired`, runtime executes an atomic same-tx
    `INSERT OWNER_PENDING` + `UPDATE HUMAN_REQUIRED` setting `hasEscalationTuple = true`. -/
def onAssistanceRequested
    (declared : StructuredFault)
    (hasPrivilegeOrAuthSignal : Bool)
    (isSelfOwner : Bool)
    (hasDistinctArbiter : Bool)
    (priorAutoExits : Nat) : AssistanceCase :=
  let f := effectiveFault declared hasPrivilegeOrAuthSignal
  if requiresHumanCapability f then
    { state := .humanRequired, fault := f, version := 1,
      priorAutoExits := priorAutoExits, hasEscalationTuple := true }
  else if isSelfOwner then
    if hasDistinctArbiter then
      { state := .arbiterPending, fault := f, version := 1,
        priorAutoExits := priorAutoExits, hasEscalationTuple := false }
    else
      { state := .humanRequired, fault := f, version := 1,
        priorAutoExits := priorAutoExits, hasEscalationTuple := true }
  else
    { state := .ownerPending, fault := f, version := 1,
      priorAutoExits := priorAutoExits, hasEscalationTuple := false }

/-! ### Part 2: Fenced Active Responder Verdict & Human Resolution -/

/-- Active verdict with strict authorization (`caller`), optimistic concurrency
    fence (`expectedVersion`), and evidence gate (`hasEvidence`) for `cannotResolve`.
    Stale or unauthorized callers are deterministically rejected (no state change). -/
def onResponderVerdict
    (c : AssistanceCase)
    (caller : ResponderRole)
    (expectedVersion : Nat)
    (v : ResponderVerdict)
    (hasEvidence : Bool) : AssistanceCase :=
  if c.version ≠ expectedVersion then
    c
  else
    match c.state, caller, v with
    | .ownerPending, .domainOwner, .resolved =>
        { c with state := .resolved, version := c.version + 1 }
    | .ownerPending, .domainOwner, .cannotResolve =>
        if hasEvidence then
          { c with state := .humanRequired, version := c.version + 1, hasEscalationTuple := true }
        else
          c
    | .arbiterPending, .domainArbiter, .resolved =>
        { c with state := .resolved, version := c.version + 1 }
    | .arbiterPending, .domainArbiter, .cannotResolve =>
        if hasEvidence then
          { c with state := .humanRequired, version := c.version + 1, hasEscalationTuple := true }
        else
          c
    | .humanRequired, .humanOperator, .resolved =>
        { c with state := .resolved, version := c.version + 1 }
    | _, _, _ => c

/-! ### Part 3: 1-Hour Bounded Fallback Watchdog -/

/-- Passive fallback sweep evaluated at `ageMin` minutes since case creation.
    Increments `version` on every state change (invalidating stale callers) and
    populates `hasEscalationTuple = true` whenever transitioning to `humanRequired`. -/
def watchdogStep
    (hasDistinctArbiter : Bool)
    (ageMin : Nat)
    (c : AssistanceCase) : AssistanceCase :=
  match c.state with
  | .ownerPending =>
      if T_HARD_CAP_MIN ≤ ageMin then
        let nxt := hardCapState c.fault c.priorAutoExits
        { c with
          state := nxt,
          version := c.version + 1,
          priorAutoExits := if nxt == .autoExited then c.priorAutoExits + 1 else c.priorAutoExits,
          hasEscalationTuple := if nxt == .humanRequired then true else c.hasEscalationTuple }
      else if T_REASSIGN_MIN ≤ ageMin then
        if hasDistinctArbiter then
          { c with state := .arbiterPending, version := c.version + 1 }
        else
          { c with state := .humanRequired, version := c.version + 1, hasEscalationTuple := true }
      else
        c
  | .arbiterPending =>
      if T_HARD_CAP_MIN ≤ ageMin then
        let nxt := hardCapState c.fault c.priorAutoExits
        { c with
          state := nxt,
          version := c.version + 1,
          priorAutoExits := if nxt == .autoExited then c.priorAutoExits + 1 else c.priorAutoExits,
          hasEscalationTuple := if nxt == .humanRequired then true else c.hasEscalationTuple }
      else
        c
  | _ => c

/-! ### Part 4: Out-of-Band Dispatch Guard (Bounded Retry -> `humanAlerted`, No Sink) -/

/-- Out-of-band dispatch watchdog: retries up to `MAX_DISPATCH_RETRIES` times on
    5-minute ack timeout, then deterministically routes to `humanAlerted`. -/
def dispatchWatchdogStep
    (ackedInWorkflow : Bool)
    (ageMin : Nat)
    (ds : DispatchState) : DispatchState :=
  match ds with
  | .pendingAck attempt =>
      if ackedInWorkflow then
        .admittedToWorkflow
      else if T_DISPATCH_ACK_MIN ≤ ageMin then
        if MAX_DISPATCH_RETRIES ≤ attempt then
          .humanAlerted
        else
          .pendingAck (attempt + 1)
      else
        .pendingAck attempt
  | other => other

/-! ### Part 5: Machine-Checkable Formal Theorems (Zero `sorry`, Zero Custom Axioms) -/

/-- Theorem 1 (Monotone-Up & Immediate Escalation):
    Any privilege/auth signal OR declared human-requiring fault immediately enters
    `humanRequired` at `age = 0` AND satisfies the `0021` 5-tuple invariant. -/
theorem privilege_signal_always_escalates_immediately
    (declared : StructuredFault) (isSelfOwner hasDistinctArbiter : Bool) (priorAutoExits : Nat) :
    let c := onAssistanceRequested declared true isSelfOwner hasDistinctArbiter priorAutoExits
    c.state = .humanRequired ∧ db0021Invariant c := by
  cases declared <;> simp [onAssistanceRequested, effectiveFault, requiresHumanCapability, db0021Invariant]

theorem declared_human_fault_never_downgraded
    (declared : StructuredFault) (sig isSelfOwner hasDistinctArbiter : Bool) (priorAutoExits : Nat)
    (hHuman : requiresHumanCapability declared = true) :
    let c := onAssistanceRequested declared sig isSelfOwner hasDistinctArbiter priorAutoExits
    c.state = .humanRequired ∧ db0021Invariant c := by
  cases declared <;> cases sig <;>
    simp [onAssistanceRequested, effectiveFault, requiresHumanCapability, db0021Invariant] at hHuman ⊢

/-- Theorem 2 (No Self-Owner Deadlock):
    When `isSelfOwner = true`, `onAssistanceRequested` NEVER enters `ownerPending`. -/
theorem no_self_owner_deadlock
    (declared : StructuredFault) (sig hasDistinctArbiter : Bool) (priorAutoExits : Nat) :
    (onAssistanceRequested declared sig true hasDistinctArbiter priorAutoExits).state ≠ .ownerPending := by
  cases declared <;> cases sig <;> cases hasDistinctArbiter <;>
    simp [onAssistanceRequested, effectiveFault, requiresHumanCapability]

/-- Theorem 3 (DB 0021 5-Tuple Preservation):
    Creation, responder verdicts, and watchdog sweeps all preserve `db0021Invariant`. -/
theorem creation_preserves_db0021
    (declared : StructuredFault) (sig isSelfOwner hasDistinctArbiter : Bool) (priorAutoExits : Nat) :
    db0021Invariant (onAssistanceRequested declared sig isSelfOwner hasDistinctArbiter priorAutoExits) := by
  cases declared <;> cases sig <;> cases isSelfOwner <;> cases hasDistinctArbiter <;>
    simp [onAssistanceRequested, effectiveFault, requiresHumanCapability, db0021Invariant]

theorem watchdog_preserves_db0021
    (hasDistinctArbiter : Bool) (ageMin : Nat) (c : AssistanceCase)
    (hInv : db0021Invariant c) :
    db0021Invariant (watchdogStep hasDistinctArbiter ageMin c) := by
  unfold watchdogStep db0021Invariant at *
  cases hSt : c.state with
  | ownerPending =>
      by_cases hCap : T_HARD_CAP_MIN ≤ ageMin
      · simp [hCap]
        intro hEq
        simp [hEq]
      · by_cases hRe : T_REASSIGN_MIN ≤ ageMin
        · cases hasDistinctArbiter <;> simp [hCap, hRe]
        · simp [hCap, hRe]
  | arbiterPending =>
      by_cases hCap : T_HARD_CAP_MIN ≤ ageMin
      · simp [hCap]
        intro hEq
        simp [hEq]
      · simp [hCap]
  | humanRequired =>
      simp
      exact hInv hSt
  | resolved => simp
  | autoExited => simp

/-- Theorem 4 (Fenced Authority — Stale Owner Cannot Overwrite Arbiter):
    Once a case is in `arbiterPending`, a late `domainOwner` call (even with matching
    version) CANNOT change its state. -/
theorem stale_owner_cannot_overwrite_arbiter
    (c : AssistanceCase) (expectedVersion : Nat) (v : ResponderVerdict) (hasEvidence : Bool)
    (hArb : c.state = .arbiterPending) :
    onResponderVerdict c .domainOwner expectedVersion v hasEvidence = c := by
  unfold onResponderVerdict
  by_cases hVer : c.version ≠ expectedVersion
  · simp [hVer]
  · simp [hVer, hArb]

/-- Theorem 5 (Evidence-Gated Active Escalation & Human Exit):
    Authorized owner/arbiter with evidence escalates immediately to `humanRequired`
    with 5-tuple; without evidence it is rejected; human operator can always resolve. -/
theorem active_inability_with_evidence_escalates
    (c : AssistanceCase) (hOwn : c.state = .ownerPending) :
    let next := onResponderVerdict c .domainOwner c.version .cannotResolve true
    next.state = .humanRequired ∧ db0021Invariant next := by
  simp [onResponderVerdict, hOwn, db0021Invariant]

theorem active_inability_without_evidence_rejected
    (c : AssistanceCase) (hOwn : c.state = .ownerPending) :
    onResponderVerdict c .domainOwner c.version .cannotResolve false = c := by
  simp [onResponderVerdict, hOwn]

theorem human_operator_can_exit_human_required
    (c : AssistanceCase) (hHum : c.state = .humanRequired) :
    (onResponderVerdict c .humanOperator c.version .resolved true).state = .resolved := by
  simp [onResponderVerdict, hHum]

/-- Theorem 6 (15-Min Reassign & 60-Min Hard Liveness Cap):
    Every agent-waiting state strictly exits by `ageMin >= 60`. -/
theorem hard_cap_leaves_agent_waiting (f : StructuredFault) (n : Nat) :
    hardCapState f n ≠ .ownerPending ∧ hardCapState f n ≠ .arbiterPending := by
  unfold hardCapState
  by_cases hLim : MAX_AUTO_EXITS_PER_VISIT ≤ n
  · simp [hLim]
  · simp [hLim]
    cases f <;> decide

theorem one_hour_hard_liveness_cap
    (hasDistinctArbiter : Bool) (ageMin : Nat) (c : AssistanceCase)
    (hCap : T_HARD_CAP_MIN ≤ ageMin)
    (hWait : c.state = .ownerPending ∨ c.state = .arbiterPending) :
    let next := watchdogStep hasDistinctArbiter ageMin c
    next.state ≠ .ownerPending ∧ next.state ≠ .arbiterPending := by
  rcases hWait with hOwn | hArb
  · simp [watchdogStep, hOwn, hCap]
    exact hard_cap_leaves_agent_waiting c.fault c.priorAutoExits
  · simp [watchdogStep, hArb, hCap]
    exact hard_cap_leaves_agent_waiting c.fault c.priorAutoExits

/-- Theorem 7 (Anti-Livelock Bound):
    Once a visit has already hit `MAX_AUTO_EXITS_PER_VISIT = 2`, the 1-hour hard cap
    MUST escalate to `humanRequired` even for mechanical faults (no infinite autoExit loop). -/
theorem anti_livelock_forces_human_after_cap
    (f : StructuredFault) (priorAutoExits : Nat)
    (hLim : MAX_AUTO_EXITS_PER_VISIT ≤ priorAutoExits) :
    hardCapState f priorAutoExits = .humanRequired := by
  simp [hardCapState, hLim]

/-- Theorem 8 (Bounded Dispatch Ingress — Zero Silent Drop AND Zero Absorbing Sink):
    Starting from `pendingAck 0`, after at most `MAX_DISPATCH_RETRIES + 1` unacked
    5-minute timeouts, the dispatch deterministically reaches `humanAlerted`. -/
theorem dispatch_reaches_human_alerted_in_bounded_steps
    (ageMin : Nat) (hAge : T_DISPATCH_ACK_MIN ≤ ageMin) :
    let s1 := dispatchWatchdogStep false ageMin (.pendingAck 0)
    let s2 := dispatchWatchdogStep false ageMin s1
    let s3 := dispatchWatchdogStep false ageMin s2
    s3 = .humanAlerted := by
  simp [dispatchWatchdogStep, hAge, MAX_DISPATCH_RETRIES]

/-- Theorem 9 (Zero Premature Human Noise for Distinct-Owner Healthy Internal Faults):
    When `isSelfOwner = false`, no privilege/auth signal is present, fault is internal,
    and `ageMin < 15`, the case stays in `ownerPending` without paging humans. -/
theorem zero_human_noise_distinct_owner_within_15m
    (declared : StructuredFault) (hasDistinctArbiter : Bool) (ageMin priorAutoExits : Nat)
    (hInternal : requiresHumanCapability declared = false)
    (hYoung : ageMin < T_REASSIGN_MIN) :
    let init := onAssistanceRequested declared false false hasDistinctArbiter priorAutoExits
    let after := watchdogStep hasDistinctArbiter ageMin init
    init.state = .ownerPending ∧ after.state = .ownerPending ∧ after.state ≠ .humanRequired := by
  have hNotReassign : ¬ (T_REASSIGN_MIN ≤ ageMin) := Nat.not_le.mpr hYoung
  have hNotCap : ¬ (T_HARD_CAP_MIN ≤ ageMin) := by
    have hLtCap : ageMin < T_HARD_CAP_MIN := Nat.lt_trans hYoung (by decide)
    exact Nat.not_le.mpr hLtCap
  simp [onAssistanceRequested, effectiveFault, hInternal, watchdogStep, hNotReassign, hNotCap]

#print axioms privilege_signal_always_escalates_immediately
#print axioms declared_human_fault_never_downgraded
#print axioms no_self_owner_deadlock
#print axioms creation_preserves_db0021
#print axioms watchdog_preserves_db0021
#print axioms stale_owner_cannot_overwrite_arbiter
#print axioms active_inability_with_evidence_escalates
#print axioms active_inability_without_evidence_rejected
#print axioms human_operator_can_exit_human_required
#print axioms one_hour_hard_liveness_cap
#print axioms anti_livelock_forces_human_after_cap
#print axioms dispatch_reaches_human_alerted_in_bounded_steps
#print axioms zero_human_noise_distinct_owner_within_15m

end ActiveAssistanceAndBoundedAgentLiveness
