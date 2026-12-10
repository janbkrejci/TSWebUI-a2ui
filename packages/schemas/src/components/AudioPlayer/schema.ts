import { type Static, Type } from "typebox"
import { componentSchema, DynamicString } from "../../schema/common"

/** Props of AudioPlayer (catalog.md C05): exactly the basic `url` and `description` (D9). */
export const AudioPlayerProps = Type.Object(
  {
    component: Type.Literal("AudioPlayer"),
    url: DynamicString({
      description:
        "The URL of the audio to be played. Allowed: http(s), blob: and data:audio/… URLs or a relative path; other schemes are rejected. Changing the URL reloads the player; a missing, rejected or failing URL shows a 'media cannot be played' notice with a link to the URL.",
    }),
    description: Type.Optional(
      DynamicString({
        description:
          "A description of the audio, such as a title or summary. Shown as a caption above the player and used as its accessible label.",
      })
    ),
  },
  {
    description:
      "Plays audio from a URL using the native browser player with controls at full width, with an optional caption.",
  }
)

export type AudioPlayerDef = Static<typeof AudioPlayerProps>

export const schema = componentSchema(AudioPlayerProps)
