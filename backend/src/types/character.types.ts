/**
 * Character profile as sent by the Flutter app with each chat request.
 *
 * Every free-text field may use the `{{char}}` and `{{user}}` placeholders,
 * which the prompt builder replaces with `name` and `userNickname`.
 */
export interface CharacterProfile {
  name: string;
  gender?: string;
  /** Bio / description. Part of the character's identity. */
  bio?: string;
  personality?: string;
  /** How the character writes: tone, pet names, emoji use, length, etc. */
  styleRules?: string[];
  /** What the character calls the user. Defaults to "you". */
  userNickname?: string;
  /** Extra custom instructions written by the user for this character. */
  additionalInstructions?: string;
}
