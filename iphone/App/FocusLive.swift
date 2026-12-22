import ActivityKit
import SwiftUI

typealias Snapshot = FocusAttributes.ContentState
typealias LiveTimer = Activity<FocusAttributes>

extension Store {
    func snapshot(now: Date, keeping previous: Snapshot? = nil) -> Snapshot? {
        guard let row, let id = row.state.current else { return nil }
        let state = row.state
        let paused = state.timer.pausedSeconds(sameTask: previous?.taskID == id)
        guard let deadline = state.timer.deadline(after: now) ?? (paused == nil ? nil : previous?.deadline)
        else { return nil }
        let generic = !hasToken && !id.hasPrefix("focus:") && message == Store.missingToken
        guard fresh || generic else { return nil }
        let name = generic ? "Todoist task" : String(title.prefix(120))
        return Snapshot(title: state.timer.rest ? "Break" : name, deadline: deadline,
                        taskID: id, revision: state.timer.rest ? nil : row.revision, paused: paused)
    }
}
