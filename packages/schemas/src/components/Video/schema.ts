import { type Static, Type } from "typebox"
import { componentSchema, DynamicString } from "../../schema/common"

/** Props of Video (catalog.md C04): the basic `url` and `posterUrl` (D9) plus `description` (D20). */
export const VideoProps = Type.Object(
  {
    component: Type.Literal("Video"),
    url: DynamicString({
      description:
        "The URL of the video to display. Allowed: http(s), blob: and data:video/… URLs or a relative path; other schemes are rejected. Changing the URL reloads the player; a missing, rejected or failing URL shows a 'media cannot be played' notice with a link to the URL.",
    }),
    posterUrl: Type.Optional(
      DynamicString({
        description:
          "The URL of the poster image to display before the video plays. Same URL rules as url, with data:image/… allowed instead of data:video/….",
      })
    ),
    description: Type.Optional(
      DynamicString({
        description:
          "Extension. Accessible label of the video, also shown in the fallback notice when the video cannot be played.",
      })
    ),
  },
  {
    description:
      "Plays a video from a URL using the native browser player with controls at full width. Shows a fallback notice with a link when the video cannot be played.",
  }
)

export type VideoDef = Static<typeof VideoProps>

export const schema = componentSchema(VideoProps)
