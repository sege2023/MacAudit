// MacAudit evidence bundler. Runs under JavaScript for Automation:
//   osascript -l JavaScript bundle.js <raw_dir> <out_file> <meta_file>
// JXA ships with every Mac, so no Python is needed. It only packs raw
// captures into one JSON file; it never interprets them.
ObjC.import('Foundation');

function readText(path) {
  var s = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null);
  if (s.isNil()) {
    // Not valid UTF-8 (some ioreg data). Fall back to Latin-1 so nothing is lost.
    s = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSISOLatin1StringEncoding, null);
  }
  return s.isNil() ? null : ObjC.unwrap(s);
}

function listDir(path) {
  var a = $.NSFileManager.defaultManager.contentsOfDirectoryAtPathError(path, null);
  return a.isNil() ? [] : ObjC.deepUnwrap(a);
}

function parseKeyValues(text) {
  var out = {};
  (text || '').split('\n').forEach(function (line) {
    var i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1);
  });
  return out;
}

function writeText(path, text) {
  var ok = $(text).writeToFileAtomicallyEncodingError(path, true, $.NSUTF8StringEncoding, null);
  if (!ok) throw new Error('could not write ' + path);
}

function run(argv) {
  var rawDir = argv[0], outFile = argv[1], metaFile = argv[2];
  var bundle = parseKeyValues(readText(metaFile));
  var captures = {};
  listDir(rawDir).sort().forEach(function (id) {
    var dir = rawDir + '/' + id;
    var meta = parseKeyValues(readText(dir + '/meta'));
    captures[id] = {
      command: (readText(dir + '/command') || '').replace(/\n$/, ''),
      status: meta.status || 'unknown',
      exit_code: meta.exit_code === '' || meta.exit_code === undefined ? null : Number(meta.exit_code),
      started_at: meta.started_at || null,
      duration_s: meta.duration_s === undefined ? null : Number(meta.duration_s),
      stdout: readText(dir + '/stdout'),
      stderr: readText(dir + '/stderr')
    };
  });
  var doc = {
    schema: 'macaudit.collector/1',
    collector_version: bundle.collector_version,
    mode: bundle.mode,
    modules: (bundle.modules || '').split(' ').filter(Boolean),
    collected_at: bundle.collected_at,
    finished_at: bundle.finished_at,
    captures: captures
  };
  writeText(outFile, JSON.stringify(doc, null, 1));
  return outFile;
}
