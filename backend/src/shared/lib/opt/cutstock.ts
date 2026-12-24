// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { CutInputs, CutPiece } from '../../typesOps'

/** Work in 1/16 inch integers so repeated kerfs never drift. */
const TICKS = 16
const tick = (inches: number) => Math.round(inches * TICKS)
const inch = (ticks: number) => ticks / TICKS

export interface Segment {
  label: string
  length: number
}

export interface CutBin {
  source: 'stock' | 'remnant'
  stockLength: number
  price: number
  segments: Segment[]
  /** Kerf plus joint allowance consumed on this stick, inches. */
  lost: number
  drop: number
  reusable: boolean
}

export interface CutPlan {
  bins: CutBin[]
  newSticks: number
  remnantsUsed: number
  materialCost: number
  /** Reusable drop value at the stick's own $/inch. */
  dropCredit: number
  usedInches: number
  boughtInches: number
  scrapInches: number
  reusableInches: number
  wastePct: number
  method: string
}

export interface CutResult {
  best: CutPlan
  naive: CutPlan
  sticksSaved: number
  dollarsSaved: number
  joints: number
  /** Fewest inches of stock any plan could consume. */
  lowerBoundSticks: number
  tooLong: CutPiece[]
}

interface Job {
  label: string
  size: number
}

/** Runs longer than a stick become full sticks plus a closing piece, joined with couplings. */
function expand(input: CutInputs): { jobs: Job[]; joints: number; tooLong: CutPiece[] } {
  const longest = Math.max(0, ...input.stocks.map((row) => row.length))
  const full = tick(longest) - tick(input.kerf)
  const jobs: Job[] = []
  const tooLong: CutPiece[] = []
  let joints = 0
  for (const piece of input.pieces) {
    if (piece.length <= 0 || piece.qty <= 0) continue
    if (longest <= 0) {
      tooLong.push(piece)
      continue
    }
    for (let n = 0; n < Math.min(500, Math.round(piece.qty)); n += 1) {
      let left = tick(piece.length)
      let part = 1
      const split = left > full
      while (left > full) {
        jobs.push({ label: `${piece.label} · ${part}`, size: full })
        left -= full - tick(input.jointAllowance)
        joints += 1
        part += 1
      }
      if (left > 0) jobs.push({ label: split ? `${piece.label} · ${part}` : piece.label, size: left })
    }
  }
  return { jobs, joints, tooLong }
}

interface OpenBin {
  source: CutBin['source']
  capacity: number
  price: number
  free: number
  jobs: Job[]
}

function finish(bins: OpenBin[], input: CutInputs, method: string, keepDrops = true): CutPlan {
  const kerf = tick(input.kerf)
  const rows: CutBin[] = bins
    .filter((bin) => bin.jobs.length)
    .map((bin) => {
      const drop = Math.max(0, bin.free)
      return {
        source: bin.source,
        stockLength: inch(bin.capacity),
        price: bin.price,
        segments: bin.jobs.map((job) => ({ label: job.label, length: inch(job.size) })),
        lost: inch(bin.jobs.length * kerf),
        drop: inch(drop),
        reusable: keepDrops && inch(drop) >= input.reusableMin,
      }
    })
  const usedInches = rows.reduce((sum, row) => sum + row.segments.reduce((part, seg) => part + seg.length, 0), 0)
  const boughtInches = rows.reduce((sum, row) => sum + row.stockLength, 0)
  const reusableInches = rows.reduce((sum, row) => sum + (row.reusable ? row.drop : 0), 0)
  const scrapInches = Math.max(0, boughtInches - usedInches - reusableInches)
  return {
    bins: rows,
    newSticks: rows.filter((row) => row.source === 'stock').length,
    remnantsUsed: rows.filter((row) => row.source === 'remnant').length,
    materialCost: rows.reduce((sum, row) => sum + row.price, 0),
    dropCredit: rows.reduce((sum, row) => sum + (row.reusable && row.source === 'stock' ? (row.drop / row.stockLength) * row.price : 0), 0),
    usedInches,
    boughtInches,
    scrapInches,
    reusableInches,
    wastePct: boughtInches > 0 ? (scrapInches / boughtInches) * 100 : 0,
    method,
  }
}

function pack(jobs: Job[], input: CutInputs, rule: 'first' | 'best', stockPick: (size: number) => { length: number; price: number }): OpenBin[] {
  const kerf = tick(input.kerf)
  // Racked drops go first, shortest first, so long remnants stay available for long pieces.
  const bins: OpenBin[] = [...input.remnants]
    .filter((length) => length > 0)
    .sort((a, b) => a - b)
    .map((length) => ({ source: 'remnant', capacity: tick(length), price: 0, free: tick(length), jobs: [] }))
  for (const job of jobs) {
    // The last cut on a stick can land on the end, so a piece fits even when its own kerf would not.
    const fits = bins.filter((bin) => bin.free >= job.size)
    const reused = fits.filter((bin) => bin.source === 'remnant')
    const pool = reused.length ? reused : fits
    let target = pool[0]
    if (rule === 'best') for (const bin of pool) if (bin.free < target.free) target = bin
    if (!target) {
      const stock = stockPick(job.size)
      target = { source: 'stock', capacity: tick(stock.length), price: stock.price, free: tick(stock.length), jobs: [] }
      bins.push(target)
    }
    target.jobs.push(job)
    target.free -= job.size + kerf
  }
  return bins
}

/** After packing, drop each stick to the cheapest stock length that still holds its cuts. */
function rightSize(bins: OpenBin[], input: CutInputs): OpenBin[] {
  return bins.map((bin) => {
    if (bin.source === 'remnant' || !bin.jobs.length) return bin
    const used = bin.capacity - bin.free
    const lastKerf = tick(input.kerf)
    const option = input.stocks
      .filter((row) => tick(row.length) >= used - lastKerf && row.price < bin.price)
      .sort((a, b) => a.price - b.price)[0]
    return option ? { ...bin, capacity: tick(option.length), price: option.price, free: tick(option.length) - used } : bin
  })
}

export function solveCuts(input: CutInputs): CutResult {
  const { jobs, joints, tooLong } = expand(input)
  const stocks = input.stocks.filter((row) => row.length > 0).sort((a, b) => a.length - b.length)
  const longest = stocks[stocks.length - 1] ?? { length: 0, price: 0 }
  const shortestThatFits = (size: number) => stocks.find((row) => tick(row.length) >= size) ?? longest
  const cheapestPerInch = (size: number) =>
    stocks.filter((row) => tick(row.length) >= size).sort((a, b) => a.price / a.length - b.price / b.length || b.length - a.length)[0] ?? longest

  const sorted = [...jobs].sort((a, b) => b.size - a.size)
  const plans: CutPlan[] = []
  for (const rule of ['first', 'best'] as const) {
    for (const pick of [shortestThatFits, cheapestPerInch, () => longest]) {
      plans.push(finish(rightSize(pack(sorted, input, rule, pick), input), input, rule === 'first' ? 'First-Fit Decreasing' : 'Best-Fit Decreasing'))
    }
  }
  const best = plans.reduce(
    (top, plan) => (plan.materialCost < top.materialCost - 1e-9 || (Math.abs(plan.materialCost - top.materialCost) < 1e-9 && plan.scrapInches < top.scrapInches) ? plan : top),
    plans[0] ?? finish([], input, 'First-Fit Decreasing'),
  )

  // What happens on the tailgate today: cut in list order, keep going until the next piece will not fit, toss the drop.
  const kerf = tick(input.kerf)
  const loose: OpenBin[] = []
  for (const job of jobs) {
    let bin = loose[loose.length - 1]
    if (!bin || bin.free < job.size) {
      const stock = shortestThatFits(Math.max(job.size, tick(stocks[0]?.length ?? 0)))
      bin = { source: 'stock', capacity: tick(stock.length), price: stock.price, free: tick(stock.length), jobs: [] }
      loose.push(bin)
    }
    bin.jobs.push(job)
    bin.free -= job.size + kerf
  }
  const naive = finish(loose, input, 'Cut in list order', false)
  const needed = jobs.reduce((sum, job) => sum + job.size, 0) - tick(input.remnants.reduce((sum, row) => sum + row, 0))
  return {
    best,
    naive,
    sticksSaved: naive.newSticks - best.newSticks,
    dollarsSaved: Math.max(0, naive.materialCost - best.materialCost),
    joints,
    lowerBoundSticks: longest.length > 0 ? Math.max(0, Math.ceil(needed / tick(longest.length))) : 0,
    tooLong,
  }
}

/** Reads 7'6", 7 ft 6 in, 90", 7.5 ft. Bare numbers are feet. */
export function parseLength(text: string): number | null {
  const clean = text.trim().toLowerCase().replace(/[′’]/g, "'").replace(/[″”]/g, '"')
  const both = clean.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot|pies|pie)\s*-?\s*(\d+(?:\.\d+)?)?\s*(?:"|in|inches|inch|pulgadas)?$/)
  if (both) return Number(both[1]) * 12 + Number(both[2] ?? 0)
  const inches = clean.match(/^(\d+(?:\.\d+)?)\s*(?:"|in|inches|inch|pulgadas)$/)
  if (inches) return Number(inches[1])
  const bare = clean.match(/^\d+(?:\.\d+)?$/)
  return bare ? Number(clean) * 12 : null
}

/** One piece per line or separated by semicolons: `label, length, qty` or `4 @ 7'6"`. */
export function parseCutList(text: string): { pieces: Omit<CutPiece, 'id'>[]; rejected: string[] } {
  const pieces: Omit<CutPiece, 'id'>[] = []
  const rejected: string[] = []
  for (const raw of text.split(/\n|;/)) {
    const line = raw.trim()
    if (!line || /^label\b/i.test(line)) continue
    const at = line.match(/^(\d+)\s*(?:@|x|pieces? (?:at|of)|pcs? (?:at|of)|piezas de|sticks? (?:at|of))\s*(.+)$/i)
    if (at) {
      const [size, ...label] = at[2].split(',')
      const length = parseLength(size)
      if (length && length > 0) {
        pieces.push({ label: label.join(',').trim() || `Piece ${pieces.length + 1}`, length, qty: Number(at[1]) })
        continue
      }
    }
    const cells = line.split(/,|\t/).map((cell) => cell.trim())
    const length = cells.length >= 3 ? parseLength(cells[1]) : cells.length === 2 ? parseLength(cells[0]) : null
    const qty = Number(cells[cells.length - 1])
    if (length && length > 0 && Number.isInteger(qty) && qty > 0) {
      pieces.push({ label: cells.length >= 3 ? cells[0] : `Piece ${pieces.length + 1}`, length, qty })
    } else {
      rejected.push(line)
    }
  }
  return { pieces, rejected }
}

export function feetInches(inches: number): string {
  const total = Math.round(inches * 4) / 4
  const feet = Math.floor(total / 12)
  const rest = total - feet * 12
  if (feet === 0) return `${rest}"`
  return rest === 0 ? `${feet}'` : `${feet}'-${rest}"`
}
