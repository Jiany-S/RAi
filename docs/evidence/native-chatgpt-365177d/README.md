# Synthetic native export example

These two small archives contain the artificial five-file manuscript used for the
`365177d` native ChatGPT engineering check. They contain no private research, account data,
native file references or download tickets. The only external content is bibliographic metadata
for the public Guo et al. paper; the paper PDF is not included.

- [`original-selected-project.zip`](original-selected-project.zip): the original comparison
  project, SHA-256 `63421e54167aa4a9a95f9fe0bf010f68b6140970da480a0c3c763690b14db5e3`.
- [`actual-accepted-project.zip`](actual-accepted-project.zip): the actual downloaded project,
  SHA-256 `2ce5d67e697d54cb9f80e0d2354337a442311bcc944b7ace33b944970dbae61d`.

Both contain `.gitignore`, `README.md`, `main.tex`, `references.bib` and `retained-asset.svg`.
Only `main.tex` changes: one accepted ` \\cite{guo2017calibration}` addition. Every other byte,
the rejected/unsupported statements, the original eight-of-ten observation and the existing
bibliography entry remain unchanged. These are development inputs, not a held-out accuracy test.

Independent validation checked the downloaded archive and compiled its extracted files unchanged
with XeLaTeX, BibTeX and two further XeLaTeX passes; all four first attempts exited zero. Shell
escape, package installation, source repair and retry were disabled. The
[sanitized checkpoint](../chatgpt-native-engineering-365177d.json) retains the hashes and limits.
Full original logs stay outside Git because they contain operator-machine paths.

For a local compilation, extract the accepted archive into an empty disposable directory and
run the existing TeX installation there. With MiKTeX, the checked sequence was:

```sh
xelatex -disable-installer -no-shell-escape -interaction=nonstopmode -halt-on-error main.tex
bibtex -disable-installer main
xelatex -disable-installer -no-shell-escape -interaction=nonstopmode -halt-on-error main.tex
xelatex -disable-installer -no-shell-escape -interaction=nonstopmode -halt-on-error main.tex
```

TeX Live uses its corresponding no-shell-escape/nonstop/halt flags and has no MiKTeX
`-disable-installer` flag. Compiling this known synthetic example is separate from safely parsing
an arbitrary researcher's upload; the application does not execute uploaded TeX.
