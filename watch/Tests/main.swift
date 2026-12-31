import Foundation

let sample = """
{"revision":8,"state":{"v":1,"account":"a","ids":["focus:one","two","three"],"index":0,
"focusTitles":{"focus:one":"Take the trash out"},"day":"2026-12-13",
"parked":{"two":{"left":70,"initial":180,"base":180,"extra":0}},
"timer":{"owner":"phone","end":1060000,"overtime":null,"left":null,"initial":600,
"extra":0,"manual":false,"idle":false,"rest":false,"pendingBreak":null}}}
"""
let now = Date(timeIntervalSince1970:1000)
let row = try JSONDecoder().decode(Row.self,from:Data(sample.utf8))
var state = row.state
try state.validate()
precondition(state.timer.seconds(at:now) == 60)
precondition(state.timer.seconds(at:now.addingTimeInterval(70)) == -10)
let skip = try state.advancing(done:false,at:now,nextSeconds:600)
precondition(skip.ids == ["two","three","focus:one"] && skip.index == 0)
precondition(skip.parked["focus:one"]?.left == 60 && skip.timer.left == 70)
precondition(skip.parked["two"] == nil)
precondition(skip.timer.end == nil && skip.timer.owner == nil)
let done = try state.advancing(done:true,at:now,nextSeconds:600)
precondition(done.ids == ["two","three"] && done.focusTitles?.isEmpty == true)
state.index = 2
let last = try state.advancing(done:false,at:now,nextSeconds:600)
precondition(last.index == 0 && last.ids == state.ids)
state.ids = ["focus:one"]
state.index = 0
precondition((try? state.advancing(done:false,at:now,nextSeconds:600)) == nil)
let empty = try state.advancing(done:true,at:now,nextSeconds:600)
precondition(empty.ids.isEmpty && empty.index == 0)
state.claimUntil = 1010000
precondition(state.locked(now) && !state.locked(now.addingTimeInterval(11)))
state.timer.rest = true
precondition((try? state.advancing(done:true,at:now,nextSeconds:600)) == nil)
state.timer.rest = false
state.timer.end = nil
state.timer.overtime = 930000
precondition(state.timer.seconds(at:now) == -70)
state.index = 99
precondition((try? state.validate()) == nil)
print("Watch session checks passed")

let paused = try row.state.changing(.pause, at: now)
precondition(paused.timer.left == 60 && paused.timer.end == nil && paused.timer.owner == nil)
let extended = try paused.changing(.extend, at: now)
precondition(extended.timer.left == 360 && extended.timer.initial == 900 && extended.timer.extra == 300)
let running = try extended.changing(.start, at: now)
precondition(running.timer.end == 1360000 && running.timer.left == nil && running.timer.owner == "focus-native")
precondition((try? running.changing(.start, at: now)) == nil)
let longer = try running.changing(.extend, at: now.addingTimeInterval(10))
precondition(longer.timer.end == 1660000 && longer.ids == running.ids)
let late = now.addingTimeInterval(400)
precondition((try? running.changing(.pause, at: late)) == nil)
let restarted = try running.changing(.extend, at: late)
precondition(restarted.timer.seconds(at: late) == 300)
var blocked = running
blocked.timer.rest = true
precondition((try? blocked.changing(.extend, at: now)) == nil)
blocked.timer.rest = false
blocked.claimUntil = 1005000
precondition((try? blocked.changing(.pause, at: now)) == nil)
blocked.claimUntil = nil
blocked.timer.overtime = 990000
blocked.timer.end = nil
let recovered = try blocked.changing(.extend, at: now)
precondition(recovered.timer.overtime == nil && recovered.timer.end == 1300000)
print("Remote control checks passed")
var cadence = SyncCadence()
for _ in 1...5 { precondition(cadence.delay(changed:false,running:false,failed:false) == 5) }
precondition(cadence.delay(changed:false,running:false,failed:false) == 15)
precondition(cadence.delay(changed:true,running:false,failed:false) == 5)
for _ in 1...10 { precondition(cadence.delay(changed:false,running:true,failed:false) == 2) }
for delay in [1,5,10,20,30] { precondition(cadence.delay(changed:false,running:false,failed:true) == delay) }
precondition(cadence.delay(changed:false,running:false,failed:false) == 5)
precondition(AlertPlan.decide(enabled:true,synced:false,timer:nil,now:now) == .keep)
precondition(AlertPlan.decide(enabled:false,synced:false,timer:nil,now:now) == .cancel)
precondition(AlertPlan.decide(enabled:true,synced:true,timer:nil,now:now) == .cancel)
precondition(AlertPlan.decide(enabled:true,synced:true,timer:paused.timer,now:now) == .cancel)
precondition(AlertPlan.decide(enabled:true,synced:true,timer:running.timer,now:late) == .cancel)
precondition(AlertPlan.decide(enabled:true,synced:true,timer:running.timer,now:now) == .schedule(deadline: now.addingTimeInterval(360), warning: now.addingTimeInterval(60)))
var short = running.timer
short.initial = 300
precondition(AlertPlan.decide(enabled:true,synced:true,timer:short,now:now) == .schedule(deadline: now.addingTimeInterval(360), warning: nil))
var nearlyDone = running.timer
nearlyDone.end = now.addingTimeInterval(240).timeIntervalSince1970 * 1000
precondition(AlertPlan.decide(enabled:true,synced:true,timer:nearlyDone,now:now) == .schedule(deadline: now.addingTimeInterval(240), warning: nil))
var resting = running.timer
resting.rest = true
precondition(AlertPlan.decide(enabled:true,synced:true,timer:resting,now:now) == .cancel)
print("Polling and alert policy checks passed")

let active = TimerReading(row.state.timer, at: now)
precondition(active.digits == "01:00" && active.progress == 0.1 && active.action == .pause)
let overdueReading = TimerReading(row.state.timer, at: now.addingTimeInterval(70))
precondition(overdueReading.digits == "+00:10" && overdueReading.action == nil && overdueReading.progress == 0)
let stopped = TimerReading(ClockState(left: 582, initial: 600), at: now)
precondition(stopped.digits == "09:42" && stopped.status == "Paused" && stopped.action == .start)
let longTimer = TimerReading(ClockState(initial: 6000), at: now)
precondition(longTimer.digits == "100:00" && longTimer.status == "Ready")
let restEnded = TimerReading(ClockState(end: 900000, initial: 60, rest: true), at: now)
precondition(restEnded.digits == "00:00" && !restEnded.overtime && restEnded.action == nil)

var queue = row.state
queue.estimates = ["two": 180, "three": 120]
queue.breaks = BreakPlan(completed: 2, short: 60, long: 300)
let ends = queue.projection(at: now)
precondition(ends["three"] == now.addingTimeInterval(60+60+70+300+120))
try queue.editQueue(["two","focus:one","three"], names: [:], durations: [:])
precondition(queue.index == 1 && queue.timer.end == row.state.timer.end)
try queue.editQueue(["two"], names: [:], durations: [:])
precondition(queue.timer.left == 70 && queue.focusTitles?.isEmpty == true)
try queue.editQueue([], names: [:], durations: [:])
try queue.editQueue(["focus:new"], names: ["focus:new":"Test"], durations: [:])
precondition(queue.current == "focus:new" && queue.timer.left == 600)
precondition(skip.recent == nil && done.recent?.first?.task == "focus:one")
precondition(done.recent?.first?.actual == 540)
try queue.editQueue(["focus:new"], names: ["focus:new":"Test"], durations: ["focus:new": 1500])
precondition(queue.estimates?["focus:new"] == 1500 && queue.plans?["focus:new"] == 1500)
precondition(queue.timer.left == 1500 && queue.timer.initial == 1500)
try queue.editQueue(["focus:new"], names: ["focus:new":"Test"], durations: ["focus:new": 0])
precondition(queue.estimates?["focus:new"] == nil && queue.plans?["focus:new"] == nil)
precondition(queue.timer.left == 600 && queue.timer.initial == 600)
queue.watchCommand = "pending"
precondition((try? queue.editQueue([], names: [:], durations: [:])) == nil)

let choice = Choice(id:"a", title:"Meet", project:"Work", labels:["team"], due:"2027-01-01", seconds:nil)
precondition(choice.matches(.tomorrow, today:"2026-12-31", tomorrow:"2027-01-01", search:"TEAM"))
precondition(!choice.matches(.current, today:"2026-12-31", tomorrow:"2027-01-01", search:""))

// Todoist fixed-timezone dates arrive with microseconds.
var pacific = Calendar(identifier: .gregorian)
pacific.timeZone = TimeZone(identifier: "America/Los_Angeles")!
precondition(Choice.dueDay("2026-12-22T03:00:00.000000Z", calendar: pacific) == "2026-12-21")
precondition(Choice.dueDay("2026-12-22T03:00:00.000Z", calendar: pacific) == "2026-12-21")
precondition(Choice.dueDay("2026-12-22T03:00:00Z", calendar: pacific) == "2026-12-21")
precondition(Choice.dueDay("2026-12-22T21:30:00", calendar: pacific) == "2026-12-22")
precondition(Choice.dueDay("2026-12-22", calendar: pacific) == "2026-12-22")
precondition(Choice.dueDay("", calendar: pacific) == "")

let catalog = Choice.catalog(["user": ["id": "me"], "projects": [], "items": [
    ["id": "mine", "content": "Mine", "responsible_uid": "me"],
    ["id": "open", "content": "Open", "responsible_uid": NSNull()],
    ["id": "theirs", "content": "Theirs", "responsible_uid": "777"]
]], account: "me")!
precondition(catalog.map(\.title) == ["Mine", "Open", "Theirs"])
precondition(catalog.filter { $0.matches(.all, today: "", tomorrow: "", search: "") }.map(\.id) == ["mine", "open"])
precondition(Choice.catalog(["user": ["id": "other"], "items": []], account: "me") == nil)
print("Task picker checks passed")

// Removing the current task continues with the task that followed it.
func edited(_ index: Int, _ order: [String]) -> String? {
    var session = row.state
    session.ids = ["a", "b", "c", "d"]
    session.index = index
    try! session.editQueue(order, names: [:], durations: [:])
    return session.current
}
precondition(edited(1, ["c", "d"]) == "c")
precondition(edited(1, ["a", "c", "d"]) == "c")
precondition(edited(1, ["d", "a", "c"]) == "c")
precondition(edited(3, ["a", "b"]) == "a")
precondition(edited(2, ["a", "c", "d"]) == "c")
precondition(edited(0, ["x"]) == "x")

func merge(_ order: [String], _ latest: [String]) -> QueueDraft {
    var draft = QueueDraft(["a", "b", "c"])
    draft.order = order
    draft.rebase(onto: latest)
    return draft
}
precondition(merge(["a", "b", "c", "x"], ["a", "b", "c"]).order == ["a", "b", "c", "x"])
precondition(merge(["a", "b", "c", "x"], ["b", "c"]).order == ["b", "c", "x"])
precondition(merge(["a", "b", "c", "x"], ["b", "c", "a", "y"]).order == ["b", "c", "a", "y", "x"])
precondition(merge(["a", "c"], ["b", "c", "a"]).order == ["c", "a"])
precondition(merge(["c", "b", "a"], ["b", "c", "y"]).order == ["c", "b", "y"])
precondition(!merge(["a", "b", "c", "x"], ["a", "b", "c", "x"]).changed)
var clash = merge(["c", "b", "a"], ["b", "c", "a", "y"])
precondition(clash.conflict != nil && clash.order == ["c", "b", "a"])
var theirs = clash
clash.resolve(keepingMine: true)
precondition(clash.order == ["c", "b", "a", "y"] && clash.changed && clash.conflict == nil)
theirs.resolve(keepingMine: false)
precondition(theirs.order == ["b", "c", "a", "y"] && !theirs.changed)
print("Queue edit checks passed")

let evening = Receipt(task: "a", completedAt: "2026-12-21T04:30:00.123Z", actual: 45, planned: nil, sittings: 1, focusTitle: nil)
let shown = evening.summary(locale: Locale(identifier: "en_US"), timeZone: pacific.timeZone)
precondition(shown.hasPrefix("1m · Dec 20") && shown.contains("8:30"))
print("History checks passed")

var fresh = Session.fresh(account: "acct")
precondition(fresh.ids.isEmpty && fresh.index == 0 && fresh.day.count == 10)
var moving = row.state
moving.ids = ["a", "b"]
moving.index = 0
moving.timer = ClockState(left: 40, initial: 60)
try moving.select(1, at: now)
precondition(moving.current == "b" && moving.parked["a"]?.left == 40 && moving.timer.left == 600)
try moving.resetTimer()
precondition(moving.timer.left == moving.timer.initial && moving.timer.end == nil)
moving.timer = ClockState(owner: "focus-native", end: 900_000, initial: 60)
precondition(moving.expire(at: now, pomodoro: true, shortBreak: 300, longBreak: 900))
precondition(moving.timer.overtime == 900_000 && moving.timer.pendingBreak == "b" && moving.breaks?.completed == 1)
try moving.beginBreak()
precondition(moving.timer.rest && moving.timer.left == 300)
try moving.startBreak(at: now)
precondition(moving.timer.end != nil)
try moving.finishBreak()
precondition(!moving.timer.rest && moving.current == "b")
print("Session control checks passed")
precondition(Endpoints.testing == false)
precondition(Endpoints.realtime == "wss://mjavqbfzscoaettdeoei.supabase.co/realtime/v1/websocket")
var counting = SyncCadence()
precondition(counting.delay(changed: true, running: true, failed: false) == 2)
precondition(counting.delay(changed: false, running: true, failed: false, live: true) == 5)
precondition(counting.delay(changed: false, running: false, failed: false, live: true) == 30)
var failing = SyncCadence()
precondition(failing.delay(changed: false, running: true, failed: true) == 1)
precondition(failing.delay(changed: false, running: true, failed: true) == 5)
print("Sync cadence checks passed")

