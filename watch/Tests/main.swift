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
