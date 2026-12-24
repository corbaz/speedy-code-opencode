// The clipboard's history on macOS, run by osascript -l JavaScript:
//
//     clipboard.js keep DIR          keeps what the clipboard holds now: run after 📥 or 🖼️ pastes it
//     clipboard.js keep-image DIR    keeps the image the clipboard holds now, whatever else it holds, and says
//                                    its number in the history (`kept ID`), or `none`
//     clipboard.js keep-gif DIR      the same for a GIF file the clipboard holds (copied in Finder), alone: `none`
//                                    for any other image
//     clipboard.js follow DIR        keeps it only when the clipboard changed since the last keep: run each
//                                    second or so while a ▾ menu or the popup of images is open
//     clipboard.js put FILE          puts an image file on the clipboard, marked as not for histories, so
//                                    pasting one from the history does not keep it again; a GIF with its file
//                                    too, so where a file is pasted it still moves
//     clipboard.js clear DIR KIND    forgets every copy of a kind: texts or images
//     clipboard.js forget DIR KIND ID   forgets one copy of a kind, by its id (an image's file too)
//
// macOS has no watcher running all the time (its endpoint security ends one), so the history there holds
// what the mod's buttons touch and what is copied while a menu of copies is open. DIR/history.json is the file clipboard.py keeps on
// Windows, by the same rules: newest first, 15 texts and 12 images at most, a copy equal to one kept goes back
// to the top, a copy that holds text is kept as text, files and what a password manager marks are not kept,
// but one GIF file is, as `images/ID.gif`, its bytes as they are, so it still moves.
// Says `text`, `image`, `skip`, `none`, `same`, `set`, `cleared` or `forgot`.
ObjC.import('AppKit')

const LIMIT = 15
const IMAGE_LIMIT = 12
const TEXT_LIMIT = 1000000
// The largest GIF kept, in bytes, as clipboard.py's: the popup of images loads each of its cards whole.
const GIF_LIMIT = 32 * 1024 * 1024
// The box a thumb fits, in pixels: a cell draws two of them, one above the other, so 16 cells by 10 rows.
const THUMB_WIDTH = 32
const THUMB_HEIGHT = 20
const files = $.NSFileManager.defaultManager

function stamp () {
  const now = new Date()
  const two = number => String(number).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`
}

function load (folder) {
  const text = $.NSString.stringWithContentsOfFileEncodingError(`${folder}/history.json`, $.NSUTF8StringEncoding, null)
  let data = {}
  try {
    data = text.isNil() ? {} : JSON.parse(text.js)
  } catch (error) {
    data = {}
  }
  return {
    next: Number.isInteger(data.next) ? data.next : 1,
    texts: (Array.isArray(data.texts) ? data.texts : []).filter(one => one && typeof one.text === 'string'),
    images: (Array.isArray(data.images) ? data.images : []).filter(one => one && typeof one.file === 'string')
  }
}

function save (folder, data) {
  $(JSON.stringify(data)).writeToFileAtomicallyEncodingError(`${folder}/history.json`, true, $.NSUTF8StringEncoding, null)
}

/**
 * The history held while a command reads and writes it again: the same hold clipboard.py takes, the folder
 * DIR/history.lock, made at once or not at all. One left by a program that died goes after 10 seconds; the wait
 * ends after five seconds anyway.
 */
function holding (folder, work) {
  const lock = `${folder}/history.lock`
  files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder, true, $(), null)
  let isHeld = false
  for (let tries = 0; tries < 100 && !isHeld; tries++) {
    isHeld = files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(lock, false, $(), null)
    if (isHeld) break
    const about = files.attributesOfItemAtPathError(lock, null)
    if (!about.isNil() && (Date.now() - about.fileModificationDate.timeIntervalSince1970 * 1000) > 10000) {
      remove(lock)
      continue
    }
    delay(0.05)
  }
  try {
    return work()
  } finally {
    if (isHeld) remove(lock)
  }
}

function remove (path) {
  files.removeItemAtPathError(path, null)
}

/** The thumb's size: the image made to fit THUMB_WIDTH x THUMB_HEIGHT with its shape, an even height. */
function thumbSize (width, height) {
  const scale = Math.min(THUMB_WIDTH / width, THUMB_HEIGHT / height)
  const small = [Math.max(1, Math.min(THUMB_WIDTH, Math.round(width * scale))), Math.max(2, Math.min(THUMB_HEIGHT, Math.round(height * scale)))]
  return [small[0], small[1] + small[1] % 2]
}

/** The image drawn at the thumb's size by the system, which blends every pixel each one stands for. */
function shrink (rep, tw, th) {
  const small = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
    null, tw, th, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0)
  if (small.isNil()) return rep
  $.NSGraphicsContext.saveGraphicsState
  const context = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(small)
  $.NSGraphicsContext.setCurrentContext(context)
  context.imageInterpolation = $.NSImageInterpolationHigh
  rep.drawInRectFromRectOperationFractionRespectFlippedHints($.NSMakeRect(0, 0, tw, th), $.NSZeroRect, $.NSCompositingOperationCopy, 1, true, $())
  $.NSGraphicsContext.restoreGraphicsState
  return small
}

function keepText (folder, text) {
  if (!text.trim() || text.length > TEXT_LIMIT) return 'none'
  const data = load(folder)
  data.texts = data.texts.filter(one => one.text !== text)
  data.texts.unshift({ id: data.next, text, at: stamp() })
  data.next += 1
  data.texts = data.texts.slice(0, LIMIT)
  save(folder, data)
  return 'text'
}

/** An image into the history: as a PNG, or as `gif`, its file's bytes as they are, where that is what was copied. */
function keepImage (folder, rep, gif) {
  const width = Number(rep.pixelsWide)
  const height = Number(rep.pixelsHigh)
  if (!width || !height) return 'none'
  const [tw, th] = thumbSize(width, height)
  const space = $.NSColorSpace.sRGBColorSpace
  const hex = value => ('0' + Math.round(Math.max(0, Math.min(1, value)) * 255).toString(16)).slice(-2)
  const small = shrink(rep, tw, th)
  const sw = Number(small.pixelsWide)
  const sh = Number(small.pixelsHigh)
  const pixels = []
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const color = small.colorAtXY(Math.min(sw - 1, Math.floor((x + 0.5) * sw / tw)), Math.min(sh - 1, Math.floor((y + 0.5) * sh / th))).colorUsingColorSpace(space)
      pixels.push(color.isNil() ? '000000' : hex(color.redComponent) + hex(color.greenComponent) + hex(color.blueComponent))
    }
  }
  // Its size and its thumb tell one copy from another: reading every byte of a large image here is slow.
  // A GIF's weight too: its first frame can be another's, and it is not the picture of that frame.
  const hash = `mac ${gif ? `gif ${Number(gif.length)} ` : ''}${width}x${height} ${pixels.join('')}`
  const data = load(folder)
  const same = data.images.filter(one => one.hash === hash && files.fileExistsAtPath(`${folder}/${one.file}`))
  let kept
  if (same.length > 0) {
    kept = Object.assign({}, same[0], { at: stamp() })
  } else {
    files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(`${folder}/images`, true, $(), null)
    const name = `images/${data.next}.${gif ? 'gif' : 'png'}`
    const made = gif || rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $())
    made.writeToFileAtomically(`${folder}/${name}`, true)
    kept = { id: data.next, file: name, at: stamp(), width, height, hash, thumb: { width: tw, height: th, pixels } }
    data.next += 1
  }
  data.images = [kept].concat(data.images.filter(one => one.hash !== hash))
  const gone = data.images.slice(IMAGE_LIMIT)
  data.images = data.images.slice(0, IMAGE_LIMIT)
  save(folder, data)
  gone.forEach(one => remove(`${folder}/${one.file}`))
  return 'image'
}

/** The path of the GIF file the clipboard holds; '' when it holds none, or other files too. */
function gifFile (board) {
  const items = board.pasteboardItems
  if (items.isNil() || Number(items.count) !== 1) return ''
  const address = items.objectAtIndex(0).stringForType('public.file-url')
  if (address.isNil()) return ''
  const url = $.NSURL.URLWithString(address)
  const path = url.isNil() || url.path.isNil() ? '' : url.path.js
  return path.toLowerCase().endsWith('.gif') ? path : ''
}

/** A GIF file copied, kept with its movement; `none` when it is no GIF, cannot be read, or is over GIF_LIMIT. */
function keepGif (folder, path) {
  const about = files.attributesOfItemAtPathError($(path).stringByResolvingSymlinksInPath, null)
  if (about.isNil() || Number(about.fileSize) > GIF_LIMIT) return 'none'
  const data = $.NSData.dataWithContentsOfFile(path)
  if (data.isNil() || Number(data.length) < 6) return 'none'
  const head = $.NSString.alloc.initWithDataEncoding(data.subdataWithRange($.NSMakeRange(0, 6)), $.NSASCIIStringEncoding)
  if (head.isNil() || !/^GIF8[79]a$/.test(head.js)) return 'none'
  const rep = $.NSBitmapImageRep.imageRepWithData(data)
  return rep.isNil() ? 'none' : keepImage(folder, rep, data)
}

function keep (folder) {
  files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder, true, $(), null)
  const board = $.NSPasteboard.generalPasteboard
  const types = ObjC.deepUnwrap(board.types) || []
  if (types.some(type => type === 'org.nspasteboard.ConcealedType' || type === 'org.nspasteboard.TransientType')) return 'skip'
  // Files copied are not kept, but one GIF is: a picture of it would not move.
  if (types.includes('public.file-url')) {
    const gif = gifFile(board)
    return gif && keepGif(folder, gif) === 'image' ? 'image' : 'skip'
  }
  const text = board.stringForType('public.utf8-plain-text')
  if (!text.isNil() && text.js.trim()) return keepText(folder, text.js)
  const image = $.NSImage.alloc.initWithPasteboard(board)
  if (image.isNil()) return 'none'
  const rep = $.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation)
  return rep.isNil() ? 'none' : keepImage(folder, rep)
}

/**
 * The image the clipboard holds, kept whatever else it holds and however it is marked: for a button pressed to
 * paste that image. Says its number in the history, the one it had when it was kept before.
 */
function keepClipboardImage (folder) {
  files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder, true, $(), null)
  const moving = keepClipboardGif(folder)
  if (moving !== 'none') return moving
  const image = $.NSImage.alloc.initWithPasteboard($.NSPasteboard.generalPasteboard)
  if (image.isNil()) return 'none'
  const rep = $.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation)
  if (rep.isNil() || keepImage(folder, rep) !== 'image') return 'none'
  return `kept ${load(folder).images[0].id}`
}

/** The GIF file the clipboard holds, kept as keepClipboardImage keeps an image: its number, or `none`. */
function keepClipboardGif (folder) {
  const gif = gifFile($.NSPasteboard.generalPasteboard)
  return gif && keepGif(folder, gif) === 'image' ? `kept ${load(folder).images[0].id}` : 'none'
}

/** The clipboard's change count: it moves each time something is copied. */
function changeCount () {
  return String(Number($.NSPasteboard.generalPasteboard.changeCount))
}

/**
 * What the clipboard holds, kept, and its change count noted in DIR/board.count, what follow compares with:
 * the count read before the copy is, so a copy made while it is kept is still taken as new next time.
 */
function keepNoted (folder) {
  const count = changeCount()
  const said = keep(folder)
  $(count).writeToFileAtomicallyEncodingError(`${folder}/board.count`, true, $.NSUTF8StringEncoding, null)
  return said
}

/** Kept only when the clipboard changed since it was last noted: a copy is kept once, not each second. */
function follow (folder) {
  const seen = $.NSString.stringWithContentsOfFileEncodingError(`${folder}/board.count`, $.NSUTF8StringEncoding, null)
  if (!seen.isNil() && seen.js === changeCount()) return 'same'
  return keepNoted(folder)
}

/**
 * An image file on the clipboard as PNG and TIFF, with the type password managers and clipboard histories
 * agree means "do not keep this" (nspasteboard.org): keep passes over it. A GIF goes with its file too.
 */
function put (file) {
  const data = $.NSData.dataWithContentsOfFile(file)
  if (data.isNil()) return 'none'
  const rep = $.NSBitmapImageRep.imageRepWithData(data)
  if (rep.isNil()) return 'none'
  const board = $.NSPasteboard.generalPasteboard
  board.clearContents
  board.setDataForType(rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()), 'public.png')
  board.setDataForType(rep.TIFFRepresentation, 'public.tiff')
  if (file.toLowerCase().endsWith('.gif')) board.setStringForType($.NSURL.fileURLWithPath(file).absoluteString, 'public.file-url')
  board.setDataForType($.NSData.data, 'org.nspasteboard.TransientType')
  return 'set'
}

function clear (folder, kind) {
  const data = load(folder)
  const gone = data[kind]
  data[kind] = []
  save(folder, data)
  if (kind === 'images') gone.forEach(one => remove(`${folder}/${one.file}`))
  return 'cleared'
}

function forget (folder, kind, id) {
  const data = load(folder)
  const gone = data[kind].filter(one => one.id === id)
  if (gone.length === 0) return 'none'
  data[kind] = data[kind].filter(one => one.id !== id)
  save(folder, data)
  if (kind === 'images') gone.forEach(one => remove(`${folder}/${one.file}`))
  return 'forgot'
}

function run (argv) {
  const [command, folder, kind, id] = argv
  if (command === 'keep' && folder) return holding(folder, () => keepNoted(folder))
  if (command === 'follow' && folder) return holding(folder, () => follow(folder))
  if (command === 'keep-image' && folder) return holding(folder, () => keepClipboardImage(folder))
  if (command === 'keep-gif' && folder) return holding(folder, () => keepClipboardGif(folder))
  if (command === 'put' && folder) return put(folder) // put's argument is the image file, not a folder
  if (command === 'clear' && folder && (kind === 'texts' || kind === 'images')) return holding(folder, () => clear(folder, kind))
  if (command === 'forget' && folder && (kind === 'texts' || kind === 'images') && /^\d+$/.test(id || '')) return holding(folder, () => forget(folder, kind, Number(id)))
  return 'usage: clipboard.js keep DIR | keep-image DIR | keep-gif DIR | follow DIR | put FILE | clear DIR texts|images | forget DIR texts|images ID'
}
