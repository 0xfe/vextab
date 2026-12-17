// Emit checkout and hosted guide pages from static templates and the final Webpack entry names.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve, posix } = require('node:path');
const { version, dependencies } = require('../package.json');

/** Each page lists its scripts in execution order. The hosted runtime supplies main and div. */
function pages(hosted, gallery) {
  const prefix = hosted ? '' : 'guide/';
  const list = [
    ['index', ['guide']], ['studies', ['studies']],
    ['triplets', ['div', 'guide-syntax', 'example-audio']],
    ['shared-score', ['main', 'guide-syntax', 'example-audio']],
  ].map(([name, scripts]) => ['guide/' + name + '.html', prefix + name + '.html', scripts]);
  for (const name of gallery?.pages ?? []) {
    list.push([resolve(gallery.out, name + '.html'), prefix + 'gallery/' + name + '.html', name === 'index' ? [] : ['main']]);
  }
  if (!hosted) list.push(
    ['tests/tests.html', 'tests.html', ['tests']],
    ['tests/playground.html', 'playground.html', ['playground']],
    ['static/div.html', 'static/div.html', ['div', 'example-audio']],
  );
  return list;
}

/** Local pages work offline. Hosted pages share the exact engine and runtime versions. */
function scriptsFor(compilation, entries, hosted, relative) {
  if (!entries.length) return '';
  const sources = hosted ? [
    'https://cdn.jsdelivr.net/npm/vexflow@' + dependencies.vexflow + '/build/cjs/vexflow.js',
    'https://cdn.jsdelivr.net/npm/vextab@' + version + '/dist/runtime/vextab.js',
  ] : [relative('vexflow.js')];
  for (const entry of entries) {
    if (hosted && (entry === 'main' || entry === 'div')) continue;
    for (const file of compilation.entrypoints.get(entry).getFiles()) {
      if (file.endsWith('.js') && !file.endsWith('.hot-update.js')) sources.push(relative(file));
    }
  }
  return [...new Set(sources)].map(src => '<script defer src="' + src + '"></script>').join('\n');
}

/** Watch every template, stylesheet and embedded example just like a module dependency. */
module.exports = function buildPages(hosted, gallery) {
  return {
    apply(compiler) {
      const { Compilation, sources } = compiler.webpack;
      compiler.hooks.thisCompilation.tap('GuidePages', compilation => {
        function read(name) {
          const file = resolve(compiler.context, name);
          compilation.fileDependencies.add(file);
          return readFileSync(file, 'utf8');
        }
        const options = { name: 'GuidePages', stage: Compilation.PROCESS_ASSETS_STAGE_SUMMARIZE };
        compilation.hooks.processAssets.tap(options, () => {
          const css = read('guide/style.css');
          const hash = createHash('sha256').update(css).digest('hex').slice(0, 16);
          const style = 'assets/guide.' + hash + '.css';
          compilation.emitAsset(style, new sources.RawSource(css));
          for (const [template, output, entries] of pages(hosted, gallery)) {
            const relative = file => posix.relative(posix.dirname(output), file);
            const scripts = scriptsFor(compilation, entries, hosted, relative);
            // Insert score text last. Its contents never become markup or template directives.
            const html = read(template)
              .replaceAll('{{importingAssets}}', String(Boolean(gallery)))
              .replaceAll('{{guideStyle}}', relative(style))
              .replaceAll('{{fonts}}', relative('fonts'))
              .replace('</head>', () => scripts + '</head>')
              .replace(/\{\{score:([\w-]+)\}\}/g, (_, name) => read('guide/scores/' + name + '.vextab')
                .trimEnd().replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'));
            compilation.emitAsset(output, new sources.RawSource(html));
          }
        });
      });
    },
  };
};
