import * as Schema from "effect/Schema";

const identity = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(256),
);

/** Whose work a linked machine takes, chosen once by the person who linked it. */
export type MachineWorkFrom =
  | {
      /** Only work the one member who linked it wrote. */
      readonly kind: "member";
      /** The member who linked it, as the host knows them. */
      readonly memberId: string;
    }
  | {
      /** Work any member of the Team wrote. */
      readonly kind: "team";
    }
  | {
      /** A host with one owner and no members, such as a standalone Oyster. */
      readonly kind: "owner";
    };

/** Maintained decoder for the setting as a home or record carries it. */
export const machineWorkFromSchema: Schema.Codec<MachineWorkFrom> =
  Schema.Union([
    Schema.Struct({ kind: Schema.Literal("member"), memberId: identity }),
    Schema.Struct({ kind: Schema.Literal("team") }),
    Schema.Struct({ kind: Schema.Literal("owner") }),
  ]);

/** Why a linked machine does not take a piece of work. */
export type MachineWorkRefusal =
  /** It began with somebody outside the Team, however many Agents passed it on. */
  | "outside"
  /** Nobody can say which member asked, or that no outsider did. */
  | "unknown"
  /** Another member wrote it, or wrote in the conversation it comes from. */
  | "another_member"
  /** The Agent may do more now than a person approved for its link. */
  | "wider_mode"
  /** The link could not confirm current authority for this work. */
  | "removed"
  /** The computer cannot accept this letter, now or on a later attempt. */
  | "unacceptable";

const refusalReceipt = Schema.Struct({
  refused: Schema.Literals([
    "outside",
    "unknown",
    "another_member",
    "wider_mode",
    "removed",
    "unacceptable",
  ]),
});

/** The refusal as a Post receipt, so the sender can say why. */
export const machineWorkRefusalReceipt = (
  refused: MachineWorkRefusal,
): Schema.Json => ({ refused });

const refusalText = {
  outside:
    "That Agent runs on a linked computer, and this work began with somebody outside the Team. Such work never goes to a linked computer.",
  unknown:
    "That Agent runs on a linked computer, and Fungi cannot tell which member asked for this work. Ask for it in a new conversation that only members write in.",
  another_member:
    "That Agent runs on a personal computer. It takes work only from the member who linked it, in a conversation where nobody else wrote.",
  wider_mode:
    "That Agent has a wider permission mode than a person approved for its linked computer. It takes no work until someone links it again with fungi link.",
  removed:
    "The link could not confirm current permission for this work. Check Team membership and the link's setting.",
  unacceptable:
    "That Agent's linked computer could not accept this work, and sending the same work again will not help.",
} satisfies Record<MachineWorkRefusal, string>;

/** One sentence for the Agent whose work was refused; none for other receipts. */
export function machineWorkRefusalText(
  receipt: Schema.Json | undefined,
): string | undefined {
  const decoded = Schema.decodeUnknownOption(refusalReceipt)(receipt);
  return decoded._tag === "None"
    ? undefined
    : refusalText[decoded.value.refused];
}

/** What the sending host attested about one mail, beside its text. */
const workFacts = Schema.Struct({
  workOrigin: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        kind: Schema.Literals(["outside", "unknown"]),
        sources: Schema.optionalKey(Schema.Array(Schema.Json)),
      }),
    ),
  ),
  workMembers: Schema.optionalKey(Schema.NullOr(Schema.Array(identity))),
});

/** The parts of an Agent mail this rule reads. */
export type MachineWorkMail = {
  /** BirdDog's key; an answer's key names the mail it answers. */
  readonly key: string;
  /** Empty for an answer, a report and an acceptance notice. */
  readonly replyTo: readonly unknown[];
  /** Present on an answer, a report and an acceptance notice. */
  readonly reply?: unknown;
  /** Host metadata, never the sender's text. */
  readonly meta?: Schema.Json | undefined;
};

/**
 * An answer to work the machine itself sent. The machine matches it to that
 * work before reading it. A later report has another cause, so it is not one.
 */
export const machineAnswersOwnWork = ({
  key,
  reply,
  replyTo,
}: MachineWorkMail): boolean => {
  const command = Schema.decodeUnknownOption(
    Schema.Struct({ commandId: Schema.String }),
  )(reply);
  return (
    replyTo.length === 0 &&
    reply !== undefined &&
    !(
      command._tag === "Some" &&
      key.endsWith(`:report:${command.value.commandId}:0`)
    ) &&
    (key.endsWith(":reply:0") || key.endsWith(":accepted"))
  );
};

/**
 * Whether a linked machine takes this mail: undefined, or why not. The Hub
 * asks before it relays or holds the mail, and the machine asks again. A
 * missing setting or statement refuses; nothing is inferred from a name.
 */
export function machineWorkRefusal(
  mail: MachineWorkMail,
  from: MachineWorkFrom | undefined,
): MachineWorkRefusal | undefined {
  if (machineAnswersOwnWork(mail)) return undefined;
  const facts = Schema.decodeUnknownOption(workFacts)(mail.meta);
  if (facts._tag === "None") return "unknown";
  const { workMembers, workOrigin } = facts.value;
  if (workOrigin === undefined) return "unknown";
  if (workOrigin !== null)
    return workOrigin.kind === "outside" || workOrigin.sources !== undefined
      ? "outside"
      : "unknown";
  if (from === undefined) return "unknown";
  if (from.kind === "owner") return undefined;
  if (workMembers == null || workMembers.length === 0) return "unknown";
  return from.kind === "team" ||
    workMembers.every((member) => member === from.memberId)
    ? undefined
    : "another_member";
}

/**
 * What a machine may state about its own mail: that the member who linked it
 * asked. Any other name comes from software the Hub does not run.
 */
export function machineSpokenMeta(
  meta: Schema.Json | undefined,
  memberId: string,
): Schema.Json | undefined {
  const fields = Schema.decodeUnknownOption(
    Schema.Record(Schema.String, Schema.Json),
  )(meta);
  if (fields._tag === "None" || !("workMembers" in fields.value)) return meta;
  const stated = Schema.decodeUnknownOption(Schema.Array(identity))(
    fields.value.workMembers,
  );
  return {
    ...fields.value,
    workMembers:
      stated._tag === "Some" &&
      stated.value.length > 0 &&
      stated.value.every((member) => member === memberId)
        ? [memberId]
        : null,
  };
}
