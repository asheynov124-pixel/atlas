import Foundation

/// What the server should do with a request once its head has been read.
public struct RequestPlan: Sendable {
    public enum Action: Sendable {
        /// Answer now. Any request body is left unread and the connection is closed afterwards.
        case respond(HTTPResponse)
        /// Read the whole body into memory (at most `limit` bytes), then answer.
        case collect(limit: Int, handler: @Sendable (Data) async -> HTTPResponse)
        /// Stream the body into `sink` as it arrives, then answer.
        case stream(UploadSink, handler: @Sendable (UploadSink) async -> HTTPResponse)
    }

    /// The route template for the log line (never the real path).
    public var template: String
    public var action: Action

    public init(template: String, action: Action) {
        self.template = template
        self.action = action
    }

    public static func respond(_ template: String, _ response: HTTPResponse) -> RequestPlan {
        RequestPlan(template: template, action: .respond(response))
    }
}

/// Implemented by `HarborService`; called once per request, off the connection's queue.
public protocol HTTPRequestHandling: AnyObject, Sendable {
    func plan(for head: HTTPRequestHead, peer: String) async -> RequestPlan
}
