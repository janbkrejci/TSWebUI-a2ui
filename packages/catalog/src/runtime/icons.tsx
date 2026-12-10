/**
 * Icon registry (RF6, X8, B20): a static map from every `IconNameT` (the 59
 * basic names of S16 plus the catalog.md C03 extensions) to a lucide-react
 * component. Only named imports are used, never the `icons` object or a
 * namespace import, so the bundler tree-shakes every icon that is not listed.
 */

import type { IconNameT } from "@tswebui/schemas/schema/common"
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  BellIcon,
  BellOffIcon,
  BuildingIcon,
  CalendarDaysIcon,
  CalendarIcon,
  CameraIcon,
  ChartColumnIcon,
  ChartPieIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleQuestionMarkIcon,
  CircleUserIcon,
  CircleXIcon,
  ClockIcon,
  CloudUploadIcon,
  CopyIcon,
  CreditCardIcon,
  DownloadIcon,
  EllipsisIcon,
  EllipsisVerticalIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  FastForwardIcon,
  FileTextIcon,
  FolderIcon,
  FunnelIcon,
  GripVerticalIcon,
  HeartIcon,
  HeartOffIcon,
  HouseIcon,
  ImageIcon,
  InboxIcon,
  InfoIcon,
  LayersIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  LinkIcon,
  ListIcon,
  LockIcon,
  LockOpenIcon,
  LogOutIcon,
  type LucideIcon,
  MailIcon,
  MapIcon,
  MapPinIcon,
  MenuIcon,
  MessageSquareIcon,
  MinusIcon,
  MonitorIcon,
  MoonIcon,
  PaperclipIcon,
  PauseIcon,
  PencilIcon,
  PhoneIcon,
  PlayIcon,
  PlusIcon,
  PrinterIcon,
  Redo2Icon,
  RefreshCwIcon,
  RewindIcon,
  SaveIcon,
  SearchIcon,
  SendIcon,
  SettingsIcon,
  Share2Icon,
  ShoppingCartIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SmartphoneIcon,
  SquareIcon,
  StarHalfIcon,
  StarIcon,
  StarOffIcon,
  SunIcon,
  TagIcon,
  TrashIcon,
  TrendingDownIcon,
  TrendingUpIcon,
  TriangleAlertIcon,
  Undo2Icon,
  UploadIcon,
  UserIcon,
  UsersIcon,
  Volume1Icon,
  Volume2Icon,
  VolumeIcon,
  VolumeXIcon,
  XIcon,
  ZapIcon,
} from "lucide-react"
import type { ReactElement } from "react"

/**
 * Every icon name mapped to its lucide component, in schema order (basic
 * first, then extensions). Typed by `IconNameT`, so a missing or extra key
 * fails the type check.
 */
export const ICON_COMPONENTS: Readonly<Record<IconNameT, LucideIcon>> = {
  // Basic catalog (S16)
  accountCircle: CircleUserIcon,
  add: PlusIcon,
  arrowBack: ArrowLeftIcon,
  arrowForward: ArrowRightIcon,
  attachFile: PaperclipIcon,
  calendarToday: CalendarIcon,
  call: PhoneIcon,
  camera: CameraIcon,
  check: CheckIcon,
  close: XIcon,
  delete: TrashIcon,
  download: DownloadIcon,
  edit: PencilIcon,
  event: CalendarDaysIcon,
  error: CircleAlertIcon,
  fastForward: FastForwardIcon,
  favorite: HeartIcon,
  favoriteOff: HeartOffIcon,
  folder: FolderIcon,
  help: CircleQuestionMarkIcon,
  home: HouseIcon,
  info: InfoIcon,
  locationOn: MapPinIcon,
  lock: LockIcon,
  lockOpen: LockOpenIcon,
  mail: MailIcon,
  menu: MenuIcon,
  moreVert: EllipsisVerticalIcon,
  moreHoriz: EllipsisIcon,
  notificationsOff: BellOffIcon,
  notifications: BellIcon,
  pause: PauseIcon,
  payment: CreditCardIcon,
  person: UserIcon,
  phone: SmartphoneIcon,
  photo: ImageIcon,
  play: PlayIcon,
  print: PrinterIcon,
  refresh: RefreshCwIcon,
  rewind: RewindIcon,
  search: SearchIcon,
  send: SendIcon,
  settings: SettingsIcon,
  share: Share2Icon,
  shoppingCart: ShoppingCartIcon,
  skipNext: SkipForwardIcon,
  skipPrevious: SkipBackIcon,
  star: StarIcon,
  starHalf: StarHalfIcon,
  starOff: StarOffIcon,
  stop: SquareIcon,
  upload: UploadIcon,
  visibility: EyeIcon,
  visibilityOff: EyeOffIcon,
  volumeDown: Volume1Icon,
  volumeMute: VolumeIcon,
  volumeOff: VolumeXIcon,
  volumeUp: Volume2Icon,
  warning: TriangleAlertIcon,
  // TSWebUI extensions (catalog.md C03)
  chevronUp: ChevronUpIcon,
  chevronDown: ChevronDownIcon,
  chevronLeft: ChevronLeftIcon,
  chevronRight: ChevronRightIcon,
  arrowUp: ArrowUpIcon,
  arrowDown: ArrowDownIcon,
  arrowUpward: ArrowUpIcon,
  arrowDownward: ArrowDownIcon,
  checkCircle: CircleCheckIcon,
  cancel: CircleXIcon,
  remove: MinusIcon,
  filter: FunnelIcon,
  sort: ArrowUpDownIcon,
  group: UsersIcon,
  schedule: ClockIcon,
  trendingUp: TrendingUpIcon,
  trendingDown: TrendingDownIcon,
  barChart: ChartColumnIcon,
  pieChart: ChartPieIcon,
  openInNew: ExternalLinkIcon,
  logout: LogOutIcon,
  label: TagIcon,
  layers: LayersIcon,
  gridView: LayoutGridIcon,
  list: ListIcon,
  inbox: InboxIcon,
  chat: MessageSquareIcon,
  bolt: ZapIcon,
  contentCopy: CopyIcon,
  lightMode: SunIcon,
  darkMode: MoonIcon,
  desktop: MonitorIcon,
  description: FileTextIcon,
  save: SaveIcon,
  undo: Undo2Icon,
  redo: Redo2Icon,
  link: LinkIcon,
  map: MapIcon,
  dashboard: LayoutDashboardIcon,
  business: BuildingIcon,
  cloudUpload: CloudUploadIcon,
  clear: XIcon,
  dragIndicator: GripVerticalIcon,
  expandMore: ChevronDownIcon,
  expandLess: ChevronUpIcon,
}

/** Default icon size in pixels (the lucide default). */
export const DEFAULT_ICON_SIZE = 24

/**
 * True when `name` is a known icon name. Only own keys count, so prototype
 * names such as "constructor" or "toString" are not icons.
 */
export function isIconName(name: unknown): name is IconNameT {
  return typeof name === "string" && Object.hasOwn(ICON_COMPONENTS, name)
}

/** The lucide component for `name`, or null when the name is unknown. */
export function getIcon(name: unknown): LucideIcon | null {
  return isIconName(name) ? ICON_COMPONENTS[name] : null
}

export interface RenderIconOptions {
  /** Width and height in pixels. Default 24. */
  size?: number
  className?: string
}

const warnedIconNames = new Set<string>()

function warnUnknownIcon(name: unknown): void {
  const key = String(name)
  if (warnedIconNames.has(key)) return
  warnedIconNames.add(key)
  console.warn(`[tswebui-a2ui] Unknown icon name "${key}"; rendering nothing.`)
}

/**
 * Renders the icon as a decorative `<svg aria-hidden="true">`. An unknown
 * name renders nothing and warns once per name.
 */
export function renderIcon(name: unknown, options: RenderIconOptions = {}): ReactElement | null {
  if (!isIconName(name)) {
    warnUnknownIcon(name)
    return null
  }
  const Icon = ICON_COMPONENTS[name]
  return (
    <Icon
      size={options.size ?? DEFAULT_ICON_SIZE}
      className={options.className}
      aria-hidden="true"
      focusable="false"
    />
  )
}
