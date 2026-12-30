import * as Schema from "effect/Schema";

/** What an Agent on a linked machine may do there, widest last. */
export const machineAgentModes = [
  "read-only",
  "workspace",
  "full-access",
] as const;
/** One Agent's permission mode, as its machine reports it. */
export type MachineAgentMode = (typeof machineAgentModes)[number];

/** Whether a mode lets an Agent do no more than the approved one does. */
export const machineModeWithin = (
  mode: MachineAgentMode,
  approved: MachineAgentMode,
): boolean =>
  machineAgentModes.indexOf(mode) <= machineAgentModes.indexOf(approved);

/** Most Agents one approval names, so a person can read all of them. */
const maximumAgents = 50;
/** How many other names a machine offers when the Team already uses one. */
export const teamAgentNameAttempts = 5;

/** Exactly what a person approves on the host's own page before a link. */
export type MachineLinkFacts = {
  /** The one Team the approval is for. */
  readonly teamId: string;
  /** What the machine calls itself. Nobody has checked it. */
  readonly machineLabel: string;
  /** Whether every member may send work, or only the one who links. */
  readonly openToTeam: boolean;
  /** The Agents in the order they join, by the machine's own words. */
  readonly agents: readonly {
    /** What the machine calls this Agent. Nobody has checked it. */
    readonly name: string;
    /** The permission mode the machine says it has. */
    readonly mode: MachineAgentMode;
  }[];
};

const claimedName = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(256),
  Schema.isTrimmed(),
);
const machineLinkFactsSchema: Schema.Codec<MachineLinkFacts> = Schema.Struct({
  teamId: claimedName,
  machineLabel: claimedName,
  openToTeam: Schema.Boolean,
  agents: Schema.Array(
    Schema.Struct({
      name: claimedName,
      mode: Schema.Literals(machineAgentModes),
    }),
  ).check(Schema.isMaxLength(maximumAgents)),
});
const factsText = Schema.fromJsonString(machineLinkFactsSchema);

/** The facts as a machine sends them when it asks for an approval code. */
export function encodeMachineLinkFacts(facts: MachineLinkFacts): string {
  if (facts.agents.length > maximumAgents)
    throw new Error(
      `One approval covers at most ${String(maximumAgents)} Agents. Link fewer.`,
    );
  return Schema.encodeSync(factsText)({
    ...facts,
    machineLabel: facts.machineLabel.trim(),
    agents: facts.agents.map(({ name, mode }) => ({ name: name.trim(), mode })),
  });
}

/** The facts a machine sent, or undefined for anything else. */
export function decodeMachineLinkFacts(
  text: string,
): MachineLinkFacts | undefined {
  const decoded = Schema.decodeUnknownOption(factsText, {
    onExcessProperty: "error",
  })(text);
  return decoded._tag === "Some" ? decoded.value : undefined;
}

/**
 * The name a machine offers the Team for one Agent. A Team holds one Agent per
 * name, so after a refusal the same name is offered with the machine's label.
 * Attempt zero is the Agent's own name.
 */
export function teamAgentName(
  name: string,
  machineLabel: string,
  attempt: number,
): string {
  if (attempt === 0) return name.trim();
  const suffix = ` (${machineLabel.trim().slice(0, 64)}${attempt === 1 ? "" : ` ${String(attempt)}`})`;
  return `${name.trim().slice(0, 256 - suffix.length)}${suffix}`;
}

/**
 * Whether a join is the one a person approved. Everything they were shown must
 * be the same; only a name the Team already uses may carry the label. The host
 * checks the Team, which a join names in its address.
 */
export function machineLinkApproved(
  approved: MachineLinkFacts,
  join: {
    readonly machineLabel: string;
    readonly openToTeam?: true;
    readonly agents: readonly {
      readonly name: string;
      readonly mode?: MachineAgentMode;
    }[];
  },
): boolean {
  return (
    join.machineLabel === approved.machineLabel &&
    (join.openToTeam === true) === approved.openToTeam &&
    join.agents.length === approved.agents.length &&
    join.agents.every(
      ({ mode }, index) => mode === approved.agents[index]?.mode,
    ) &&
    Array.from({ length: teamAgentNameAttempts + 1 }).some((_, attempt) =>
      join.agents.every(
        ({ name }, index) =>
          name ===
          teamAgentName(
            approved.agents[index]?.name ?? "",
            approved.machineLabel,
            attempt,
          ),
      ),
    )
  );
}
