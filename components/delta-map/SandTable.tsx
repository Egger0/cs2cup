'use client'

import { useEffect, useRef, useState } from 'react'
import { hardwareBackend } from '@/components/home/solar/hardware'
import {
  NIGHT_LEVEL,
  SAND_DEFAULT_KINDS,
  type DeltaMapSummary,
  type SandKind,
  type SandPoint,
} from '@/lib/delta-sand'
import { ROUTE_STOPS, type SandPlan, type Waypoint } from '@/lib/sand-routes'
import type { SandRuntime } from './runtime'
import { SandDrawer, type SandTab } from './SandDrawer'
import { SandLayers } from './SandLayers'
import { SandRail } from './SandRail'
import { SandStage, type SandMode } from './SandStage'
import styles from './SandTable.module.css'
import { useSandRoute } from './useSandRoute'
import { useSandData } from './useSandData'

export function SandTable({
  maps,
  initial,
  initialLevel,
  initialRoute,
  loadouts,
  plans,
  shared,
}: {
  maps: DeltaMapSummary[]
  initial: string
  initialLevel: number
  initialRoute: Waypoint[]
  loadouts: string
  plans: SandPlan[]
  shared: SandPlan | null
}) {
  const host = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const runtime = useRef<SandRuntime | null>(null)
  const ground = useRef<(x: number, y: number) => void>(() => {})
  const pickRef = useRef<(point: SandPoint | null) => void>(() => {})
  const [mapId, setMapId] = useState(initial)
  const [level, setLevel] = useState(shared?.level ?? initialLevel)
  const [kinds, setKinds] = useState<ReadonlySet<SandKind>>(() => new Set(SAND_DEFAULT_KINDS))
  const [mode, setMode] = useState<SandMode>('loading')
  const [renderedMap, setRenderedMap] = useState<string | null>(null)
  const [booted, setBooted] = useState(false)
  const [hovered, setHovered] = useState<SandPoint | null>(null)
  const [selected, setSelected] = useState<SandPoint | null>(null)
  const [building, setBuilding] = useState<number | null>(null)
  const [floor, setFloor] = useState<string | null>(null)
  const [region, setRegion] = useState<[number, number] | null>(null)
  const { route, routing, stop, plan, setRouting, setStop, edit, open } = useSandRoute(
    shared,
    initialRoute,
  )
  const [tab, setTab] = useState<SandTab>('intel')
  const drawer = useRef<HTMLDivElement>(null)
  const map = maps.find(entry => entry.id === mapId) ?? maps[0]!
  const { data: current, failed, retry } = useSandData(map.id)
  const stageMode = !current || (mode === 'solid' && renderedMap !== map.id) ? 'loading' : mode

  useEffect(() => {
    const controller = new AbortController()
    let gaveUp = false
    const give = () => {
      gaveUp = true
      runtime.current?.destroy()
      runtime.current = null
      if (!controller.signal.aborted) setMode('flat')
    }
    const watchdog = window.setTimeout(() => !runtime.current && give(), 12000)
    const device = navigator as Navigator & {
      deviceMemory?: number
      connection?: { saveData?: boolean }
    }
    const thin =
      window.innerWidth < 700 &&
      (Boolean(device.connection?.saveData) || (device.deviceMemory ?? 8) <= 4)
    void (thin ? Promise.resolve(null) : hardwareBackend())
      .then(async backend => {
        if (!backend) throw new Error('No usable 3D backend')
        const { startSandTable } = await import('./runtime')
        return startSandTable(
          host.current!,
          overlay.current!,
          backend,
          {
            hover: setHovered,
            select: point => pickRef.current(point),
            ground: (x, y) => ground.current(x, y),
            ready: id => {
              setRenderedMap(id)
              setMode('solid')
            },
            fail: give,
          },
          controller.signal,
        )
      })
      .then(instance => {
        window.clearTimeout(watchdog)
        if (controller.signal.aborted || gaveUp) return instance?.destroy()
        runtime.current = instance
        setBooted(Boolean(instance))
      })
      .catch(give)
    return () => {
      window.clearTimeout(watchdog)
      controller.abort()
      runtime.current?.destroy()
      runtime.current = null
    }
  }, [])

  useEffect(() => {
    const url = new URL(location.href)
    url.searchParams.set('map', map.id)
    if (level) url.searchParams.set('level', String(level))
    else url.searchParams.delete('level')
    history.replaceState(history.state, '', url)
  }, [map.id, level])

  const levelName = map.levels[level] ?? ''
  useEffect(() => {
    if (booted) void runtime.current?.show(current)
  }, [booted, current])
  useEffect(() => {
    if (booted) runtime.current?.level(level)
  }, [booted, level])
  useEffect(() => runtime.current?.kinds(kinds), [booted, kinds])
  useEffect(() => runtime.current?.building(building, floor), [booted, current, building, floor])
  useEffect(() => runtime.current?.route(route), [booted, current, route])
  useEffect(() => runtime.current?.night(NIGHT_LEVEL.test(levelName)), [booted, levelName])
  useEffect(() => runtime.current?.relabel(), [booted, current, hovered, selected, building])
  useEffect(() => {
    const element = drawer.current
    if (!booted || !element) return
    const wide = matchMedia('(min-width: 1100px)')
    const sync = () => runtime.current?.inset(wide.matches ? element.offsetWidth + 24 : 0)
    const observer = new ResizeObserver(sync)
    observer.observe(element)
    wide.addEventListener('change', sync)
    return () => {
      observer.disconnect()
      wide.removeEventListener('change', sync)
    }
  }, [booted])

  const focusPoint = (point: SandPoint) => {
    setRegion(null)
    setSelected(point)
    setKinds(previous => (previous.has(point[0]) ? previous : new Set([...previous, point[0]])))
    const [owner, code] = (point[6] ?? '').split(':')
    if (code) {
      setBuilding(Number(owner))
      setFloor(code)
      setTab('floors')
    } else {
      setBuilding(null)
      setFloor(null)
      runtime.current?.focus(point[1], point[2], 1.2)
    }
  }
  useEffect(() => {
    const append = (point: Waypoint) =>
      edit(previous => (previous.length >= ROUTE_STOPS.max ? previous : [...previous, point]))
    ground.current = (x, y) => {
      if (routing) append([x, y])
      else runtime.current?.focus(x, y)
    }
    pickRef.current = point => {
      if (routing && point && !point[6]) append([point[1], point[2]])
      else setSelected(point)
    }
  }, [routing, edit])
  const visit = (index: number, path = route) => {
    const point = path[index]
    if (!point) return
    setStop(index)
    setBuilding(null)
    setFloor(null)
    runtime.current?.focus(point[0], point[1], 1.1)
  }
  const reset = () => {
    setSelected(null)
    setHovered(null)
    setBuilding(null)
    setFloor(null)
    setRegion(null)
  }

  const focusRegion = (x: number, y: number) => {
    reset()
    if (stageMode === 'solid') runtime.current?.focus(x, y, 1.3)
    if (stageMode === 'flat') {
      setRegion([x, y])
      host.current
        ?.querySelector(`[data-sand-region][data-x="${x}"][data-y="${y}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    }
  }

  const chooseMap = (id: string) => {
    if (id === map.id) return
    setMapId(id)
    setLevel(0)
    setTab('intel')
    setRouting(false)
    edit([])
    reset()
  }
  const points = current?.levels[level]?.points ?? []

  return (
    <div className={styles.table} data-mode={stageMode} data-routing={routing}>
      <SandStage
        host={host}
        overlay={overlay}
        data={current}
        mapId={map.id}
        mode={stageMode}
        failed={failed}
        region={region}
        level={level}
        kinds={kinds}
        pinned={hovered ?? selected}
        building={building}
        floor={floor}
        routing={routing}
        route={route}
        stop={stop}
        runtime={runtime}
        onPoint={point => {
          if (routing && !point[6]) ground.current(point[1], point[2])
          else focusPoint(point)
        }}
        onRegion={focusRegion}
        onFloor={setFloor}
        onGround={(x, y) => ground.current(x, y)}
        onStop={visit}
        onOverview={() => {
          reset()
          runtime.current?.overview()
        }}
      >
        <SandRail maps={maps} current={map.id} onChoose={chooseMap} />
        <SandLayers points={points} kinds={kinds} onKinds={setKinds} />
      </SandStage>
      <div ref={drawer} className={styles.drawerSlot}>
        <SandDrawer
          map={map}
          data={current}
          failed={failed}
          onRetry={retry}
          flat={stageMode === 'flat'}
          level={level}
          tab={tab}
          selected={selected}
          building={building}
          floor={floor}
          routing={routing}
          route={route}
          stop={stop}
          plans={plans.filter(entry => entry.mapId === map.id)}
          plan={plan}
          loadouts={loadouts}
          onTab={setTab}
          onLevel={value => {
            setLevel(value)
            reset()
          }}
          onPoint={focusPoint}
          onRegion={focusRegion}
          onBuilding={(index, code) => {
            setSelected(null)
            setBuilding(index)
            setFloor(code)
          }}
          onRouting={setRouting}
          onRoute={edit}
          onStop={visit}
          onPlan={entry => {
            setLevel(entry.level)
            setSelected(null)
            open(entry)
            visit(0, entry.waypoints)
          }}
          onClear={() => setSelected(null)}
        />
      </div>
    </div>
  )
}
