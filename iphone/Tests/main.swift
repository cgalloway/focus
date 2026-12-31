import Foundation

let now = Date(timeIntervalSince1970: 1800000000)
let target = now.addingTimeInterval(898)
var timer = ClockState(end: target.timeIntervalSince1970 * 1000, initial: 900)
precondition(timer.deadline(after: now) == target)
precondition(timer.deadline(after: now.addingTimeInterval(100)) == target)
precondition(timer.deadline(after: target) == nil)
timer.overtime = now.timeIntervalSince1970 * 1000
precondition(timer.deadline(after: now) == nil)
timer.overtime = nil
timer.end = nil
timer.left = 898
precondition(timer.deadline(after: now) == nil)
print("Deadline checks passed")
precondition(timer.pausedSeconds(sameTask:true) == 898)
precondition(timer.pausedSeconds(sameTask:false) == nil)
timer.rest = true
precondition(timer.pausedSeconds(sameTask:true) == nil)
timer.rest = false
timer.overtime = now.timeIntervalSince1970 * 1000
precondition(timer.pausedSeconds(sameTask:true) == nil)
precondition(FocusComment.text(actualSeconds: 90, plannedSeconds: 60) == "Focus: 2m actual vs 1m planned (+1m)")
precondition(FocusComment.text(actualSeconds: 20, plannedSeconds: nil) == "Focus: 0m actual (no plan set)")
precondition(BackgroundSync.delay(signedIn: false, liveActivity: true, wantsAlerts: true, remaining: 600) == nil)
precondition(BackgroundSync.delay(signedIn: true, liveActivity: true, wantsAlerts: false, remaining: 1800) == 60)
precondition(BackgroundSync.delay(signedIn: true, liveActivity: false, wantsAlerts: false, remaining: nil) == 120)
precondition(BackgroundSync.delay(signedIn: true, liveActivity: false, wantsAlerts: true, remaining: 1800) == 900)
precondition(BackgroundSync.delay(signedIn: true, liveActivity: false, wantsAlerts: true, remaining: 90) == 60)
print("Background sync scheduling checks passed")
let alertNow = Date(timeIntervalSince1970: 1000)
let longRun = ClockState(end: 1_360_000, initial: 900)
precondition(AlertPlan.decide(enabled: true, synced: true, timer: longRun, now: alertNow) == .schedule(deadline: alertNow.addingTimeInterval(360), warning: alertNow.addingTimeInterval(60)))
let shortRun = ClockState(end: 1_360_000, initial: 300)
precondition(AlertPlan.decide(enabled: true, synced: true, timer: shortRun, now: alertNow) == .schedule(deadline: alertNow.addingTimeInterval(360), warning: nil))
print("Alert policy checks passed")
