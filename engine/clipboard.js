// The clipboard's history on macOS, run by osascript -l JavaScript:
//
//     clipboard.js keep DIR          keeps what the clipboard holds now: run after 📥 or 🖼️ pastes it
//     clipboard.js clear DIR KIND    forgets every copy of a kind: texts or images
//     clipboard.js forget DIR KIND ID   forgets one copy of a kind, by its id (an image's file too)
//
// macOS has no watcher (its endpoint security ends a program that watches the clipboard), so the history
// there holds what is pasted with the mod's buttons. DIR/history.json is the file clipboard.py keeps on
// Windows, by the same rules: newest first, 15 texts and 12 images at most, a copy equal to one kept goes back
// to the top, a copy that holds text is kept as text, files and what a password manager marks are not kept.
// Says `text`, `image`, `skip`, `none`, `cleared` or `forgot`.
ObjC.import('AppKit')

const LIMIT = 15
const IMAGE_LIMIT = 12
const TEXT_LIMIT = 1000000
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

function keepImage (folder, rep) {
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
  const hash = `mac ${width}x${height} ${pixels.join('')}`
  const data = load(folder)
  const same = data.images.filter(one => one.hash === hash && files.fileExistsAtPath(`${folder}/${one.file}`))
  let kept
  if (same.length > 0) {
    kept = Object.assign({}, same[0], { at: stamp() })
  } else {
    files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(`${folder}/images`, true, $(), null)
    const name = `images/${data.next}.png`
    rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()).writeToFileAtomically(`${folder}/${name}`, true)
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

function keep (folder) {
  files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder, true, $(), null)
  const board = $.NSPasteboard.generalPasteboard
  const types = ObjC.deepUnwrap(board.types) || []
  if (types.some(type => type === 'org.nspasteboard.ConcealedType' || type === 'org.nspasteboard.TransientType' || type === 'public.file-url')) return 'skip'
  const text = board.stringForType('public.utf8-plain-text')
  if (!text.isNil() && text.js.trim()) return keepText(folder, text.js)
  const image = $.NSImage.alloc.initWithPasteboard(board)
  if (image.isNil()) return 'none'
  const rep = $.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation)
  return rep.isNil() ? 'none' : keepImage(folder, rep)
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
  if (command === 'keep' && folder) return keep(folder)
  if (command === 'clear' && folder && (kind === 'texts' || kind === 'images')) return clear(folder, kind)
  if (command === 'forget' && folder && (kind === 'texts' || kind === 'images') && /^\d+$/.test(id || '')) return forget(folder, kind, Number(id))
  return 'usage: clipboard.js keep DIR | clear DIR texts|images | forget DIR texts|images ID'
}
